/**
 * 命令处理的完整流程（docs/9 §13 的 P1-A 垂直闭环的业务部分）。
 * 用内存存储把真实内容、真实的运行时跑起来：建角色 → 新手故事 → 第一份委托 → 精品店 → 小屋。
 * 这里验证的全部是领域规则：奖励固定、同一实例不重复发放、余额不为负、视图不能伪造完成。
 */
import { describe, expect, it } from 'vitest';
import type { AppRuntime } from '../../src/app/runtime';
import type { CommandReply } from '../../src/domain/api';
import type { Tier } from '../../src/domain/model/base';
import type { SkillStats } from '../../src/domain/model/state';
import type { GoalSnapshot } from '../../src/domain/tasks/challenge';
import { MemoryRepository } from '../../src/storage/memory';
import { dispatch, makeCharacter, makeRuntime, must, refused, viewOf } from './helpers';

type ListenGoal = Extract<GoalSnapshot, { kind: 'listenSelect' }>;

/**
 * 真的把一份委托做完再交付。pick 默认选正确答案；传 wrongFirst 会先选错一次。
 * 听选题从候选里选；数物题把缺的一个一个放上盘子再交付。
 */
async function finishChallenge(runtime: AppRuntime, options: { wrongFirst?: boolean; tray?: 't1' } = {}): Promise<Extract<CommandReply, { type: 'Settlement' }>> {
  const instance = runtime.currentState!.challenges.active;
  if (!instance) throw new Error('没有进行中的委托');
  const step = (goalId: string, input: Extract<Parameters<typeof dispatch>[1], { type: 'SubmitStep' }>['input']) =>
    must(dispatch(runtime, { type: 'SubmitStep', instanceId: instance.id, goalId, input }));
  for (const goal of instance.goals) {
    if (goal.kind === 'listenSelect') {
      if (options.wrongFirst) await step(goal.id, { type: 'choose', candidateId: goal.candidates.find((id) => !goal.correct.includes(id))! });
      await step(goal.id, { type: 'choose', candidateId: goal.correct[0]! });
      continue;
    }
    for (const target of goal.targets) {
      const have = goal.prePlaced.find((pre) => pre.tray === target.tray && pre.item === target.item)?.count ?? 0;
      for (let index = have; index < target.count; index++) await step(goal.id, { type: 'add', tray: target.tray, item: target.item });
    }
    await step(goal.id, { type: 'submit' });
  }
  const reply = await must(dispatch(runtime, { type: 'CompleteChallenge', instanceId: instance.id }));
  if (reply.type !== 'Settlement') throw new Error(`交付没有得到结算结果：${reply.type}`);
  return reply;
}

/** 模拟「已经练出来了」的角色：直接往存储里写学习记录（测试专用的准备步骤，不经过正常练习） */
async function expertCharacter(tier: Tier, families: string[]) {
  const repository = new MemoryRepository();
  const runtime = await makeCharacter({ repository });
  const stats: SkillStats = {
    tier,
    unlocked: tier,
    current: [],
    recent: [],
    cooldown: 0,
    counts: { independent: 9, hinted: 0, skipped: 0 },
    lastAt: 0,
  };
  await repository.write((tx) => tx.put('learning', viewOf(runtime).id, Object.fromEntries(families.map((family) => [family, stats]))));
  await runtime.refresh();
  return runtime;
}

const SALON = ['en.listen.clothes'];

/** 走完新手故事的第一段，停在「二选一」分支上 */
async function reachChoice(runtime: AppRuntime): Promise<void> {
  await must(dispatch(runtime, { type: 'SceneEntered', scene: 'home' }));
  await must(dispatch(runtime, { type: 'StoryTalkDone', storyId: 'story_new_home' }));
  await must(dispatch(runtime, { type: 'PlaceFurniture', instanceId: 'f_lamp', x: 0, y: 3, rotation: 0 }));
  await must(dispatch(runtime, { type: 'InteractPet', action: 'pet' }));
}

/** 走完换装分支的新手故事，停在「挑一件心爱的小物」 */
async function reachDecorStory(runtime: AppRuntime): Promise<void> {
  await reachChoice(runtime);
  await must(dispatch(runtime, { type: 'StoryChoice', storyId: 'story_new_home', option: 0 }));
  await must(dispatch(runtime, { type: 'SceneEntered', scene: 'salon' }));
  await must(dispatch(runtime, { type: 'AcceptChallenge', templateId: 'salon.listen.word', tier: 1, storyId: 'story_new_home_dress' }));
  await finishChallenge(runtime);
}

function skillOf(runtime: AppRuntime, id: string): SkillStats {
  return runtime.currentState!.learning[id] ?? { tier: 1, unlocked: 1, current: [], recent: [], cooldown: 0, counts: { independent: 0, hinted: 0, skipped: 0 }, lastAt: 0 };
}

describe('新建角色', () => {
  it('25 个星星币起步，自带免费衣物和四件基础家具，第一段故事自动开始', async () => {
    const runtime = await makeCharacter();
    const view = viewOf(runtime);
    expect(view.coins).toBe(25);
    expect(view.stars).toBe(0);
    expect(view.nickname).toBe('小莓');
    expect(view.look.outfit.dress).toBe('dress_pink');
    expect(view.ownedItems).toContain('dress_blue');
    expect(view.ownedItems).not.toContain('dress_purple');
    expect(view.room.furniture.map((item) => item.furnitureId).sort()).toEqual(['bed', 'lamp', 'rug', 'table']);
    expect(view.pet).toMatchObject({ kind: 'cat', name: '咪咪', affinity: 0 });
    expect(view.stories.map((story) => [story.id, story.step.type])).toEqual([['story_new_home', 'talk']]);
    expect(view.scenes.map((scene) => [scene.id, scene.unlocked])).toEqual([
      ['town', true],
      ['home', true],
      ['salon', true],
      ['bakery', true],
      ['shop', false],
    ]);
    expect(view.town).toMatchObject({ level: 1, xp: 0, xpToNext: 40 });
    expect(view.professions.map((profession) => profession.id)).toEqual(['stylist', 'baker']);
  });

  it('昵称会被清理；不合法的造型换回默认值并记下来', async () => {
    const runtime = await makeRuntime();
    await must(
      runtime.createCharacter({
        nickname: '  <b>小<b>莓  ',
        look: { appearance: { skin: 'honey', eyes: 'blue' }, outfit: { dress: 'nosuch', shoes: 'shoes_white', crown: 'dress_pink' } as never },
        pet: { kind: 'dragon', name: '' },
      }),
    );
    const view = viewOf(runtime);
    expect(view.nickname).toBe('b小b莓');
    expect(view.look.appearance).toEqual({ skin: 'honey', eyes: 'blue' });
    // 没买的裙子不会被写进造型；放错槽位的也不会
    expect(view.look.outfit.dress).toBe('dress_pink');
    expect(view.look.outfit.crown).toBe('crown_gold');
    expect(view.look.outfit.shoes).toBe('shoes_white');
    expect(runtime.currentState!.progress.unknownItemIds.sort()).toEqual(['dress_pink', 'nosuch']);
    // 不认识的宠物退回默认
    expect(view.pet.kind).toBe('cat');
  });

  it('最多 5 个角色；建完自动选中', async () => {
    const runtime = await makeRuntime();
    expect(runtime.store.get().characterId).toBeNull();
    for (let index = 0; index < 5; index++) {
      expect((await runtime.createCharacter({ nickname: `角色${index}`, look: null, pet: { kind: 'cat', name: '' } })).ok).toBe(true);
    }
    expect(viewOf(runtime).nickname).toBe('角色4');
    const sixth = await refused(runtime.createCharacter({ nickname: '第六个', look: null, pet: { kind: 'cat', name: '' } }));
    expect(sixth.code).toBe('LIMIT_EXCEEDED');
    expect(runtime.store.get().characters).toHaveLength(5);
  });
});

describe('新手故事：新家的钥匙', () => {
  it('聊天 → 摆家具 → 摸伙伴 → 二选一，奖励只发一次', async () => {
    const runtime = await makeCharacter();
    await reachChoice(runtime);
    // 摸伙伴：每个动作第一次有 2 个币的小奖励
    expect(viewOf(runtime).coins).toBe(27);
    expect(viewOf(runtime).stories[0]).toMatchObject({ id: 'story_new_home', stepIndex: 3, step: { type: 'choice' } });

    await must(dispatch(runtime, { type: 'StoryChoice', storyId: 'story_new_home', option: 0 }));
    const view = viewOf(runtime);
    expect(view.coins, '故事奖励 5 币').toBe(32);
    expect(view.town.xp).toBe(5);
    expect(view.stories.map((story) => [story.id, story.step.type])).toEqual([['story_new_home_dress', 'visit']]);
    expect(view.stories[0]!.scene).toBe('salon');
    // 没选的那条分支从此关闭
    expect(runtime.currentState!.quests.stories.story_new_home_cook.status).toBe('closed');
    expect(runtime.currentState!.quests.stories.story_new_home.status).toBe('done');

    // 同一段故事不会再发一次奖励
    expect((await refused(dispatch(runtime, { type: 'StoryChoice', storyId: 'story_new_home', option: 1 }))).code).toBe('NOT_ALLOWED');
    expect(viewOf(runtime).coins).toBe(32);
    // 重复摸伙伴能增进感情，但不再发币
    await must(dispatch(runtime, { type: 'InteractPet', action: 'pet' }));
    expect(viewOf(runtime).coins).toBe(32);
    expect(viewOf(runtime).pet.affinity).toBe(2);
  });

  it('步骤顺序不能跳：还没聊天就不能选分支，精品店还没开门', async () => {
    const runtime = await makeCharacter();
    expect((await refused(dispatch(runtime, { type: 'StoryChoice', storyId: 'story_new_home', option: 0 }))).code).toBe('NOT_ALLOWED');
    expect((await refused(dispatch(runtime, { type: 'SceneEntered', scene: 'shop' }))).code).toBe('LOCKED');
    // 摆家具的步骤还在：摸伙伴不会让故事前进
    await must(dispatch(runtime, { type: 'InteractPet', action: 'pet' }));
    expect(viewOf(runtime).stories[0]!.stepIndex).toBe(0);
  });

  it('跳过故事不发奖励，但后面的故事照样能接、场景解锁照样生效', async () => {
    const runtime = await makeCharacter();
    await must(dispatch(runtime, { type: 'SkipStory', storyId: 'story_new_home' }));
    expect(viewOf(runtime).coins).toBe(25);
    // 没有选分支：两条分支都可以接
    expect(viewOf(runtime).stories.map((story) => story.id).sort()).toEqual(['story_new_home_cook', 'story_new_home_dress']);
    await must(dispatch(runtime, { type: 'SkipStory', storyId: 'story_new_home_dress' }));
    expect(viewOf(runtime).scenes.find((scene) => scene.id === 'shop')?.unlocked, '解锁是进度门槛，跳过也生效').toBe(true);
    expect(viewOf(runtime).stories.map((story) => story.id).sort()).toEqual(['story_first_decor', 'story_new_home_cook']);
    await must(dispatch(runtime, { type: 'SkipStory', storyId: 'story_first_decor' }));
    await must(dispatch(runtime, { type: 'SkipStory', storyId: 'story_new_home_cook' }));
    expect(viewOf(runtime).stories).toEqual([]);
    expect(runtime.currentState!.progress.claimed).toEqual([]);
    expect(viewOf(runtime).coins).toBe(25);
    // 已结束的故事不能再跳过
    expect((await refused(dispatch(runtime, { type: 'SkipStory', storyId: 'story_new_home' }))).code).toBe('NOT_ALLOWED');
  });
});

describe('故事里的第一份委托', () => {
  it('进店后接单 → 做对 → 交付：委托不发工资，故事发 20 币、1 枚星章和贴纸，解锁精品店', async () => {
    const runtime = await makeCharacter();
    await reachChoice(runtime);
    await must(dispatch(runtime, { type: 'StoryChoice', storyId: 'story_new_home', option: 0 }));
    // 还没进店时不能接这份委托
    expect((await refused(dispatch(runtime, { type: 'AcceptChallenge', templateId: 'salon.listen.word', tier: 1, storyId: 'story_new_home_dress' }))).code).toBe('NOT_ALLOWED');
    await must(dispatch(runtime, { type: 'SceneEntered', scene: 'salon' }));
    expect(viewOf(runtime).stories[0]!.step.type).toBe('challenge');

    const accepted = await must(dispatch(runtime, { type: 'AcceptChallenge', templateId: 'salon.listen.word', tier: 1, storyId: 'story_new_home_dress' }));
    expect(accepted.type).toBe('Challenge');
    const instance = runtime.currentState!.challenges.active!;
    expect(instance).toMatchObject({ sequence: 1, storyId: 'story_new_home_dress', tier: 1, status: 'active', quote: { owner: 'story', baseCoins: 6, independentBonus: 2 } });
    // 不属于这段故事的委托不能挂到它名下
    expect((await refused(dispatch(runtime, { type: 'AcceptChallenge', templateId: 'bakery.count.place', tier: 1, storyId: 'story_new_home_dress' }))).code).toBe('LIMIT_EXCEEDED');
    expect(viewOf(runtime).coins).toBe(32);
    // 还没做完不能交付
    expect((await refused(dispatch(runtime, { type: 'CompleteChallenge', instanceId: instance.id }))).code).toBe('NOT_ALLOWED');

    const reply = await finishChallenge(runtime);
    expect(reply).toMatchObject({ type: 'Settlement', replay: false, settlement: { kind: 'independent', coins: 0, townXP: 0 } });
    const view = viewOf(runtime);
    expect(view.coins).toBe(52);
    expect(view.stars).toBe(1);
    expect(view.stickers).toEqual(['st_first_order']);
    expect(view.town.xp).toBe(25);
    expect(view.scenes.find((scene) => scene.id === 'shop')?.unlocked).toBe(true);
    expect(view.stories.map((story) => story.id)).toEqual(['story_first_decor']);
    expect(view.challenge).toBeNull();
    // 学习证据照常记录
    expect(skillOf(runtime, 'en.listen.clothes').counts.independent).toBe(1);
    // 职业经验不重复发：故事里的委托不另发职业经验
    expect(view.professions.find((profession) => profession.id === 'stylist')!.xp).toBe(0);
  });

  it('甜品分支同理', async () => {
    const runtime = await makeCharacter();
    await reachChoice(runtime);
    await must(dispatch(runtime, { type: 'StoryChoice', storyId: 'story_new_home', option: 1 }));
    await must(dispatch(runtime, { type: 'SceneEntered', scene: 'bakery' }));
    await must(dispatch(runtime, { type: 'AcceptChallenge', templateId: 'bakery.count.place', tier: 1, storyId: 'story_new_home_cook' }));
    const reply = await finishChallenge(runtime);
    expect(reply.type).toBe('Settlement');
    expect(viewOf(runtime).coins).toBe(52);
    expect(viewOf(runtime).stories.map((story) => story.id)).toEqual(['story_first_decor']);
    expect(skillOf(runtime, 'math.count').counts.independent).toBe(1);
  });
});

describe('日常委托：固定奖励、只发一次', () => {
  it('独立完成 D1：6 + 2 = 8 币，小镇和职业经验各进一笔', async () => {
    const runtime = await makeCharacter();
    await must(dispatch(runtime, { type: 'AcceptChallenge', templateId: 'salon.listen.word', tier: 1 }));
    const instance = runtime.currentState!.challenges.active!;
    expect(instance).toMatchObject({ sequence: 1, storyId: null, quote: { owner: 'standard', baseCoins: 6, independentBonus: 2, townXP: 6, professionXP: 5 } });
    runtime.markHeard(instance.id, 'g1', true);
    const reply = await finishChallenge(runtime);
    expect(reply.settlement).toEqual({ kind: 'independent', coins: 8, townXP: 6, professionXP: 5 });
    const view = viewOf(runtime);
    expect(view.coins).toBe(33);
    expect(view.town.xp).toBe(6);
    expect(view.professions.find((profession) => profession.id === 'stylist')).toMatchObject({ level: 1, xp: 5, xpToNext: 19 });
    const metrics = runtime.currentState!.progress.metrics;
    expect(metrics.orders).toBe(1);
    expect(metrics['orders:en']).toBe(1);
    // 独立完成的题，考到的英文单词另外各记一次词汇证据
    const words = Object.entries(metrics).filter(([key]) => key.startsWith('word:'));
    expect(words.length).toBeGreaterThanOrEqual(1);
    expect(words.map(([, value]) => value)).toEqual(words.map(() => 1));
    expect(runtime.currentState!.challenges.closed).toHaveLength(1);
  });

  it('第一次选错再做对：算提示后完成，只拿基础工资 6', async () => {
    const runtime = await makeCharacter();
    await must(dispatch(runtime, { type: 'AcceptChallenge', templateId: 'salon.listen.word', tier: 1 }));
    const instance = runtime.currentState!.challenges.active!;
    runtime.markHeard(instance.id, 'g1', true);
    const reply = await finishChallenge(runtime, { wrongFirst: true });
    expect(reply.settlement).toEqual({ kind: 'hinted', coins: 6, townXP: 6, professionXP: 5 });
    expect(viewOf(runtime).coins).toBe(31);
    expect(skillOf(runtime, 'en.listen.clothes').counts.hinted).toBe(1);
    expect(skillOf(runtime, 'en.listen.clothes').counts.independent).toBe(0);
  });

  it('请提示到第 3 级（看到中文意思）之后做对：算提示后完成', async () => {
    const runtime = await makeCharacter();
    await must(dispatch(runtime, { type: 'AcceptChallenge', templateId: 'salon.listen.word', tier: 1 }));
    const instance = runtime.currentState!.challenges.active!;
    runtime.markHeard(instance.id, 'g1', true);
    const first = await must(dispatch(runtime, { type: 'RequestHint', instanceId: instance.id, goalId: 'g1' }));
    expect(first).toMatchObject({ type: 'Hint', level: 1 });
    await must(dispatch(runtime, { type: 'RequestHint', instanceId: instance.id, goalId: 'g1' }));
    const third = await must(dispatch(runtime, { type: 'RequestHint', instanceId: instance.id, goalId: 'g1' }));
    expect(third).toMatchObject({ type: 'Hint', level: 3 });
    expect(viewOf(runtime).challenge!.steps[0]).toMatchObject({ hintLevel: 3, revealed: true });
    expect(viewOf(runtime).coins, '提示不扣钱').toBe(25);
    const reply = await finishChallenge(runtime);
    expect(reply.settlement).toEqual({ kind: 'hinted', coins: 6, townXP: 6, professionXP: 5 });
  });

  it('提示阶梯一共 5 级：第 4 级示范（划掉一个错误选项 / 代放一个），第 5 级一起完成', async () => {
    const runtime = await makeCharacter();
    await must(dispatch(runtime, { type: 'AcceptChallenge', templateId: 'salon.listen.word', tier: 1 }));
    const instance = runtime.currentState!.challenges.active!;
    for (let level = 1; level <= 4; level++) await must(dispatch(runtime, { type: 'RequestHint', instanceId: instance.id, goalId: 'g1' }));
    const goal = instance.goals[0] as ListenGoal;
    const afterDemo = viewOf(runtime).challenge!.steps[0];
    expect(afterDemo).toMatchObject({ status: 'active', hintLevel: 4 });
    expect(afterDemo.kind === 'listenSelect' && afterDemo.hidden.length).toBe(1);
    expect(afterDemo.kind === 'listenSelect' && afterDemo.hidden[0] === goal.correct[0]).toBe(false);
    expect(afterDemo.kind === 'listenSelect' && afterDemo.candidates).toHaveLength(goal.candidates.length);
    const last = await must(dispatch(runtime, { type: 'RequestHint', instanceId: instance.id, goalId: 'g1' }));
    expect(last).toMatchObject({ type: 'Hint', level: 5 });
    expect(viewOf(runtime).challenge).toMatchObject({ ready: true });
    expect(viewOf(runtime).challenge!.steps[0]).toMatchObject({ status: 'solved', outcome: 'hinted' });
    await must(dispatch(runtime, { type: 'CompleteChallenge', instanceId: instance.id }));
    expect(viewOf(runtime).coins).toBe(31);

    // 数物的第 4 级：代放一个该放的
    await must(dispatch(runtime, { type: 'AcceptChallenge', templateId: 'bakery.count.place', tier: 1 }));
    const bakery = runtime.currentState!.challenges.active!;
    for (let level = 1; level <= 4; level++) await must(dispatch(runtime, { type: 'RequestHint', instanceId: bakery.id, goalId: 'g1' }));
    const counts = viewOf(runtime).challenge!.steps[0];
    expect(counts.kind === 'countObjects' && Object.values(counts.working.counts).reduce((sum, count) => sum + count, 0)).toBe(1);
  });

  it('跳过这一步再交付：只拿 2 个币的生活感谢，不记独立证据，不降档', async () => {
    const runtime = await makeCharacter();
    await must(dispatch(runtime, { type: 'AcceptChallenge', templateId: 'salon.listen.word', tier: 1 }));
    const instance = runtime.currentState!.challenges.active!;
    await must(dispatch(runtime, { type: 'SkipStep', instanceId: instance.id, goalId: 'g1' }));
    expect(viewOf(runtime).challenge).toMatchObject({ ready: true });
    const reply = await must(dispatch(runtime, { type: 'CompleteChallenge', instanceId: instance.id }));
    expect(reply).toMatchObject({ type: 'Settlement', settlement: { kind: 'lifeThanks', coins: 2, townXP: 0, professionXP: 0 } });
    expect(viewOf(runtime).coins).toBe(27);
    expect(viewOf(runtime).town.xp).toBe(0);
    expect(skillOf(runtime, 'en.listen.clothes').counts.skipped).toBe(1);
    expect(skillOf(runtime, 'en.listen.clothes').tier).toBe(1);
  });

  it('还有步骤没做完时不能交付；取消不发任何东西', async () => {
    const runtime = await makeCharacter();
    await must(dispatch(runtime, { type: 'AcceptChallenge', templateId: 'bakery.count.top_up', tier: 1 }));
    const instance = runtime.currentState!.challenges.active!;
    expect((await refused(dispatch(runtime, { type: 'CompleteChallenge', instanceId: instance.id }))).code).toBe('NOT_ALLOWED');
    await must(dispatch(runtime, { type: 'CancelChallenge', instanceId: instance.id }));
    expect(viewOf(runtime).coins).toBe(25);
    expect(viewOf(runtime).challenge).toBeNull();
    expect(runtime.currentState!.progress).toMatchObject({ closedThrough: 1, challengeSequence: 1 });
    // 同一份委托不能「复活」再结算
    expect((await refused(dispatch(runtime, { type: 'CompleteChallenge', instanceId: instance.id }))).code).toBe('ALREADY_DONE');
    expect((await refused(dispatch(runtime, { type: 'CancelChallenge', instanceId: instance.id }))).code).toBe('NOT_FOUND');
  });

  it('同一时间只能有一份进行中的委托', async () => {
    const runtime = await makeCharacter();
    await must(dispatch(runtime, { type: 'AcceptChallenge', templateId: 'salon.listen.word', tier: 1 }));
    const second = await refused(dispatch(runtime, { type: 'AcceptChallenge', templateId: 'bakery.count.place', tier: 1 }));
    expect(second.code).toBe('LIMIT_EXCEEDED');
  });

  it('重复点「交付」只结算一次：返回原结果，钱和经验都不变', async () => {
    const runtime = await makeCharacter();
    await must(dispatch(runtime, { type: 'AcceptChallenge', templateId: 'salon.listen.word', tier: 1 }));
    const instance = runtime.currentState!.challenges.active!;
    runtime.markHeard(instance.id, 'g1', true);
    await finishChallenge(runtime);
    const coins = viewOf(runtime).coins;
    const xp = viewOf(runtime).town.xp;
    for (let repeat = 0; repeat < 3; repeat++) {
      const reply = await must(dispatch(runtime, { type: 'CompleteChallenge', instanceId: instance.id }));
      expect(reply).toMatchObject({ type: 'Settlement', replay: true });
    }
    expect(viewOf(runtime).coins).toBe(coins);
    expect(viewOf(runtime).town.xp).toBe(xp);
    expect(runtime.currentState!.progress.metrics.orders).toBe(1);
    expect(skillOf(runtime, 'en.listen.clothes').counts.independent).toBe(1);
    // 已结算的步骤也不能再作答
    expect((await refused(dispatch(runtime, { type: 'SubmitStep', instanceId: instance.id, goalId: 'g1', input: { type: 'choose', candidateId: 'x' } }))).code).toBe('ALREADY_DONE');
  });

  it('界面不能上报候选之外的东西；视图里没有正确答案', async () => {
    const runtime = await makeCharacter();
    await must(dispatch(runtime, { type: 'AcceptChallenge', templateId: 'salon.listen.word', tier: 1 }));
    const instance = runtime.currentState!.challenges.active!;
    const goal = instance.goals[0]!;
    // 发型永远不会出现在候选里，所以一定是不合法的上报
    const outside = await refused(dispatch(runtime, { type: 'SubmitStep', instanceId: instance.id, goalId: goal.id, input: { type: 'choose', candidateId: 'hair_long' } }));
    expect(outside.code).toBe('INVALID_INPUT');
    expect(viewOf(runtime).challenge!.steps[0]!.status).toBe('active');
    expect(JSON.stringify(viewOf(runtime).challenge)).not.toContain('"correct"');
    // 不认识的步骤
    expect((await refused(dispatch(runtime, { type: 'RequestHint', instanceId: instance.id, goalId: 'g9' }))).code).toBe('NOT_FOUND');
  });

  it('数物：放错东西、放太多都会被拒绝；拿走和刷新后现场还在', async () => {
    const runtime = await makeCharacter();
    await must(dispatch(runtime, { type: 'AcceptChallenge', templateId: 'bakery.count.place', tier: 1 }));
    const instance = runtime.currentState!.challenges.active!;
    const goal = instance.goals[0];
    if (goal.kind !== 'countObjects') throw new Error('应该是数物题');
    const target = goal.targets[0]!;
    expect((await refused(dispatch(runtime, { type: 'SubmitStep', instanceId: instance.id, goalId: 'g1', input: { type: 'add', tray: target.tray, item: 'flour' } }))).code).toBe('INVALID_INPUT');
    expect((await refused(dispatch(runtime, { type: 'SubmitStep', instanceId: instance.id, goalId: 'g1', input: { type: 'remove', tray: target.tray, item: target.item } }))).code).toBe('INVALID_INPUT');
    await must(dispatch(runtime, { type: 'SubmitStep', instanceId: instance.id, goalId: 'g1', input: { type: 'add', tray: target.tray, item: target.item } }));
    await must(dispatch(runtime, { type: 'SubmitStep', instanceId: instance.id, goalId: 'g1', input: { type: 'add', tray: target.tray, item: target.item } }));
    await must(dispatch(runtime, { type: 'SubmitStep', instanceId: instance.id, goalId: 'g1', input: { type: 'remove', tray: target.tray, item: target.item } }));
    // 重新读取（模拟刷新）：盘子里留着 1 个
    await runtime.refresh();
    const working = viewOf(runtime).challenge!.steps[0];
    expect(working.kind === 'countObjects' && working.working.counts[`${target.tray}/${target.item}`]).toBe(1);
    // 数量不对就交付：算一次错误，不扣钱
    const wrong = await must(dispatch(runtime, { type: 'SubmitStep', instanceId: instance.id, goalId: 'g1', input: { type: 'submit' } }));
    expect(wrong).toMatchObject({ type: 'Step', correct: false, solved: false });
    expect(viewOf(runtime).coins).toBe(25);
  });

  it('没开放的档位不能选；模板和档位必须对得上', async () => {
    const runtime = await makeCharacter();
    expect((await refused(dispatch(runtime, { type: 'AcceptChallenge', templateId: 'salon.listen.phrase', tier: 2 }))).code).toBe('NOT_UNLOCKED');
    expect((await refused(dispatch(runtime, { type: 'AcceptChallenge', templateId: 'salon.listen.word', tier: 2 }))).code).toBe('NOT_ALLOWED');
    expect((await refused(dispatch(runtime, { type: 'AcceptChallenge', templateId: 'nosuch.template', tier: 1 }))).code).toBe('NOT_FOUND');
  });

  it('D4 的顺序指令：必须先做第一步；独立完成拿 18 + 5 = 23 币', async () => {
    const runtime = await expertCharacter(4, SALON);
    expect(viewOf(runtime).skills.find((skill) => skill.id === 'en.listen.clothes')).toMatchObject({ tier: 4, unlocked: 4 });
    await must(dispatch(runtime, { type: 'AcceptChallenge', templateId: 'salon.listen.sequence', tier: 4 }));
    const instance = runtime.currentState!.challenges.active!;
    const [first, secondGoal] = instance.goals as ListenGoal[];
    expect(first.prompt.text.startsWith('First, ')).toBe(true);
    expect(secondGoal.prompt.text.startsWith('Then, ')).toBe(true);
    runtime.markHeard(instance.id, first.id, true);
    runtime.markHeard(instance.id, secondGoal.id, true);
    const second = await refused(
      dispatch(runtime, { type: 'SubmitStep', instanceId: instance.id, goalId: secondGoal.id, input: { type: 'choose', candidateId: secondGoal.correct[0]! } }),
    );
    expect(second.code).toBe('NOT_ALLOWED');
    const reply = await finishChallenge(runtime);
    expect(reply.settlement).toEqual({ kind: 'independent', coins: 23, townXP: 18, professionXP: 14 });
    expect(viewOf(runtime).town.level).toBe(1);
  });

  it('D3 的两件物品可以任意顺序完成；17 币', async () => {
    const runtime = await expertCharacter(3, SALON);
    await must(dispatch(runtime, { type: 'AcceptChallenge', templateId: 'salon.listen.two_items', tier: 3 }));
    const instance = runtime.currentState!.challenges.active!;
    const [first, second] = instance.goals as ListenGoal[];
    expect(first.prompt).toEqual(second.prompt);
    runtime.markHeard(instance.id, first.id, true);
    runtime.markHeard(instance.id, second.id, true);
    await must(dispatch(runtime, { type: 'SubmitStep', instanceId: instance.id, goalId: second.id, input: { type: 'choose', candidateId: second.correct[0]! } }));
    await must(dispatch(runtime, { type: 'SubmitStep', instanceId: instance.id, goalId: first.id, input: { type: 'choose', candidateId: first.correct[0]! } }));
    const reply = await must(dispatch(runtime, { type: 'CompleteChallenge', instanceId: instance.id }));
    expect(reply).toMatchObject({ type: 'Settlement', settlement: { kind: 'independent', coins: 17, townXP: 13, professionXP: 10 } });
  });
});

describe('没有声音的英语题', () => {
  it('没有听到声音：证据记阅读，不计入听力的难度记录', async () => {
    const runtime = await makeCharacter();
    await must(dispatch(runtime, { type: 'AcceptChallenge', templateId: 'salon.listen.word', tier: 1 }));
    await finishChallenge(runtime);
    // 没有音频层回报，heardAudio 为 false
    const stats = skillOf(runtime, 'en.listen.clothes');
    expect(stats.counts.independent).toBe(1);
    expect(stats.current).toHaveLength(0);
  });

  it('听到了声音：证据记听力，进入难度记录', async () => {
    const runtime = await makeCharacter();
    await must(dispatch(runtime, { type: 'AcceptChallenge', templateId: 'salon.listen.word', tier: 1 }));
    const instance = runtime.currentState!.challenges.active!;
    runtime.markHeard(instance.id, 'g1', true);
    await finishChallenge(runtime);
    expect(skillOf(runtime, 'en.listen.clothes').current).toHaveLength(1);
  });

  it('家长选了只读模式：即使播了声音也只算阅读', async () => {
    const runtime = await makeCharacter();
    await must(dispatch(runtime, { type: 'UpdateSettings', patch: { englishMode: 'reading' } }));
    await must(dispatch(runtime, { type: 'AcceptChallenge', templateId: 'salon.listen.word', tier: 1 }));
    const instance = runtime.currentState!.challenges.active!;
    runtime.markHeard(instance.id, 'g1', true);
    await finishChallenge(runtime);
    expect(Object.values(runtime.currentState!.learning).every((stats) => stats.current.length === 0)).toBe(true);
  });
});

describe('英语 D1 → D2：真实任务更复杂，预览工资增加', () => {
  it('独立完成若干次 D1（都听到了声音）后开放 D2，之后接到的是句子题，工资 9–12', async () => {
    const runtime = await makeCharacter();
    const unlocked: string[] = [];
    runtime.events.on('TierUnlocked', (event) => unlocked.push(`${event.skillId}:${event.tier}`));
    const heard = (): void => {
      const instance = runtime.currentState!.challenges.active;
      if (instance) for (const goal of instance.goals) runtime.markHeard(instance.id, goal.id, true);
    };
    // 规则：最近 8 次有效尝试里至少 7 次独立、至少 4 种题目、最近 3 次都独立。
    // 同一道题短期内重复出现不算新的证据，所以实际需要的次数会略多于 8 次。
    let tasks = 0;
    while (unlocked.length === 0 && tasks < 30) {
      expect(runtime.store.get().offers!.salon.map((offer) => [offer.templateId, offer.reason])).toEqual([['salon.listen.word', 'current']]);
      const accepted = await must(dispatch(runtime, { type: 'AcceptChallenge', templateId: 'salon.listen.word', tier: 1 }));
      expect(accepted.type).toBe('Challenge');
      heard();
      await finishChallenge(runtime);
      tasks += 1;
    }
    expect(unlocked).toEqual(['en.listen.clothes:2']);
    expect(tasks).toBeGreaterThanOrEqual(8);
    expect(tasks).toBeLessThanOrEqual(16);
    expect(viewOf(runtime).coins).toBe(25 + tasks * 8);
    expect(runtime.store.get().offers!.salon.map((offer) => [offer.templateId, offer.reason, offer.coins])).toEqual([
      ['salon.listen.phrase', 'current', { min: 9, max: 12 }],
      ['salon.listen.word', 'review', { min: 6, max: 8 }],
    ]);
    // 低难度回退：选更简单的复习题不收回已开放的档，钱也不少给
    await must(dispatch(runtime, { type: 'AcceptChallenge', templateId: 'salon.listen.word', tier: 1 }));
    heard();
    await finishChallenge(runtime);
    expect(viewOf(runtime).skills.find((skill) => skill.id === 'en.listen.clothes')!.unlocked).toBe(2);
    // 接 D2 的句子题
    await must(dispatch(runtime, { type: 'AcceptChallenge', templateId: 'salon.listen.phrase', tier: 2 }));
    const instance = runtime.currentState!.challenges.active!;
    expect(instance.tier).toBe(2);
    expect((instance.goals[0] as ListenGoal).prompt.text.length).toBeGreaterThan(8);
    heard();
    const reply = await finishChallenge(runtime);
    expect(reply.settlement.coins).toBe(12);
    // D3 还没开放
    expect((await refused(dispatch(runtime, { type: 'AcceptChallenge', templateId: 'salon.listen.two_items', tier: 3 }))).code).toBe('NOT_UNLOCKED');
  });

  it('主动挑复习类（更简单的）委托：推荐档降一格，已开放的档和钱都不受影响', async () => {
    const runtime = await expertCharacter(2, SALON);
    expect(viewOf(runtime).coins).toBe(25);
    const before = viewOf(runtime).skills.find((skill) => skill.id === 'en.listen.clothes')!;
    // 模拟最近几次都要提示：推荐档会降到 D1，D2 变成「挑战」
    await must(dispatch(runtime, { type: 'AcceptChallenge', templateId: 'salon.listen.word', tier: 1 }));
    runtime.currentState!.challenges.active!.goals.forEach((goal) => runtime.markHeard(instanceIdOf(runtime), goal.id, true));
    await finishChallenge(runtime, { wrongFirst: true });
    const after = viewOf(runtime).skills.find((skill) => skill.id === 'en.listen.clothes')!;
    expect(after.unlocked, '已开放的档不收回').toBe(before.unlocked);
    expect(viewOf(runtime).coins).toBe(31);
  });
});

function instanceIdOf(runtime: AppRuntime): string {
  return runtime.currentState!.challenges.active!.id;
}

describe('小屋：换装和摆家具', () => {
  it('没买的衣服不能永久穿戴；买了才能穿', async () => {
    const runtime = await makeCharacter();
    const denied = await refused(dispatch(runtime, { type: 'SetOutfit', slot: 'dress', itemId: 'dress_purple' }));
    expect(denied.code).toBe('NOT_OWNED');
    await must(dispatch(runtime, { type: 'SetOutfit', slot: 'dress', itemId: 'dress_blue' }));
    expect(viewOf(runtime).look.outfit.dress).toBe('dress_blue');
    // 放错槽位不行
    expect((await refused(dispatch(runtime, { type: 'SetOutfit', slot: 'shoes', itemId: 'dress_blue' }))).code).toBe('INVALID_INPUT');
    // 外观
    await must(dispatch(runtime, { type: 'SetAppearance', appearance: { skin: 'cocoa', eyes: 'green' } }));
    expect(viewOf(runtime).look.appearance).toEqual({ skin: 'cocoa', eyes: 'green' });
    expect(runtime.currentState!.progress.metrics.dressChanges).toBe(1);
    // 买了就能穿
    await must(dispatch(runtime, { type: 'BuyItem', requestId: 'buy-1', itemId: 'dress_purple' }));
    await must(dispatch(runtime, { type: 'SetOutfit', slot: 'dress', itemId: 'dress_purple' }));
    expect(viewOf(runtime).look.outfit.dress).toBe('dress_purple');
  });

  it('摆家具：合法位置才放得下，放不下的位置状态不变', async () => {
    const runtime = await makeCharacter();
    const before = viewOf(runtime).room.furniture.find((item) => item.instanceId === 'f_lamp')!;
    const denied = await refused(dispatch(runtime, { type: 'PlaceFurniture', instanceId: 'f_lamp', x: 5, y: 0, rotation: 0 }));
    expect(denied.code).toBe('CANNOT_PLACE');
    expect(viewOf(runtime).room.furniture.find((item) => item.instanceId === 'f_lamp')).toEqual(before);
    await must(dispatch(runtime, { type: 'PlaceFurniture', instanceId: 'f_lamp', x: 2, y: 3, rotation: 0 }));
    expect(viewOf(runtime).room.furniture.find((item) => item.instanceId === 'f_lamp')).toMatchObject({ x: 2, y: 3 });
    // 收回仓库
    await must(dispatch(runtime, { type: 'StoreFurniture', instanceId: 'f_lamp' }));
    expect(viewOf(runtime).room.furniture.some((item) => item.instanceId === 'f_lamp')).toBe(false);
    expect(viewOf(runtime).storage.some((item) => item.instanceId === 'f_lamp')).toBe(true);
    // 没有的家具
    expect((await refused(dispatch(runtime, { type: 'PlaceFurniture', instanceId: 'f_sofa', x: 0, y: 2, rotation: 0 }))).code).toBe('NOT_OWNED');
  });

  it('伙伴：没解锁的动作会被拒绝，重复互动不发工资，睡觉是开关', async () => {
    const runtime = await makeCharacter();
    expect((await refused(dispatch(runtime, { type: 'InteractPet', action: 'brush' }))).code).toBe('LOCKED');
    await must(dispatch(runtime, { type: 'InteractPet', action: 'pet' }));
    await must(dispatch(runtime, { type: 'InteractPet', action: 'pet' }));
    expect(viewOf(runtime).pet.affinity).toBe(2);
    // 亲密度到 2 解锁睡觉
    expect(viewOf(runtime).pet.actions.find((action) => action.id === 'sleep')).toMatchObject({ unlocked: true });
    expect(viewOf(runtime).pet.actions.find((action) => action.id === 'brush')).toMatchObject({ unlocked: false });
    expect(viewOf(runtime).coins).toBe(27);
    await must(dispatch(runtime, { type: 'InteractPet', action: 'sleep' }));
    expect(viewOf(runtime).pet.sleeping).toBe(true);
    // 睡着时摸它只是叫醒，不加亲密度
    await must(dispatch(runtime, { type: 'InteractPet', action: 'pet' }));
    expect(viewOf(runtime).pet).toMatchObject({ sleeping: false, affinity: 2 });
    expect(viewOf(runtime).coins).toBe(27);
    // 猫最喜欢玩球：玩过之后解锁洗澡
    await must(dispatch(runtime, { type: 'InteractPet', action: 'play' }));
    expect(viewOf(runtime).pet.actions.find((action) => action.id === 'wash')).toMatchObject({ unlocked: true });
    expect(viewOf(runtime).coins).toBe(29);
  });
});

describe('精品店、愿望单和「挑一件心爱的小物」', () => {
  it('购买：扣钱、进仓库；同一个请求重试只扣一次；余额不足安全', async () => {
    const runtime = await makeCharacter();
    const bought = await must(dispatch(runtime, { type: 'BuyItem', requestId: 'buy-1', itemId: 'dress_purple' }));
    expect(bought).toMatchObject({ type: 'Bought', itemId: 'dress_purple', price: 15, replay: false });
    expect(viewOf(runtime).coins).toBe(10);
    const replay = await must(dispatch(runtime, { type: 'BuyItem', requestId: 'buy-1', itemId: 'dress_purple' }));
    expect(replay).toMatchObject({ type: 'Bought', replay: true });
    expect(viewOf(runtime).coins).toBe(10);
    // 永久道具不能重复买
    expect((await refused(dispatch(runtime, { type: 'BuyItem', requestId: 'buy-2', itemId: 'dress_purple' }))).code).toBe('ALREADY_DONE');
    // 钱不够：不扣钱
    const poor = await refused(dispatch(runtime, { type: 'BuyItem', requestId: 'buy-3', itemId: 'dress_aurora' }));
    expect(poor.code).toBe('INSUFFICIENT_COINS');
    expect(viewOf(runtime).coins).toBe(10);
    expect((await refused(dispatch(runtime, { type: 'BuyItem', requestId: '', itemId: 'dress_red' }))).code).toBe('INVALID_INPUT');
    expect((await refused(dispatch(runtime, { type: 'BuyItem', requestId: 'buy-4', itemId: 'crown_none' }))).code).toBe('NOT_FOUND');
  });

  it('家具有数量：可以买多件，每件一个独立的实例', async () => {
    const runtime = await makeRuntime();
    await must(runtime.createCharacter({ nickname: '小莓', look: null, pet: { kind: 'cat', name: '' } }));
    await must(dispatch(runtime, { type: 'BuyItem', requestId: 't-1', itemId: 'teddy' }));
    await must(dispatch(runtime, { type: 'BuyItem', requestId: 't-2', itemId: 'teddy' }));
    expect(viewOf(runtime).coins).toBe(25 - 16);
    const teddies = viewOf(runtime).storage.filter((item) => item.furnitureId === 'teddy').map((item) => item.instanceId);
    expect(teddies).toEqual(['f_teddy_1', 'f_teddy_2']);
    await must(dispatch(runtime, { type: 'PlaceFurniture', instanceId: 'f_teddy_2', x: 11, y: 6, rotation: 0 }));
    expect(viewOf(runtime).storage.filter((item) => item.furnitureId === 'teddy')).toHaveLength(1);
  });

  it('愿望单最多 3 个，已有的不能加', async () => {
    const runtime = await makeCharacter();
    await must(dispatch(runtime, { type: 'AddWish', itemId: 'dress_aurora' }));
    await must(dispatch(runtime, { type: 'AddWish', itemId: 'sofa' }));
    await must(dispatch(runtime, { type: 'AddWish', itemId: 'starry' }));
    await must(dispatch(runtime, { type: 'AddWish', itemId: 'dress_aurora' }));
    expect(viewOf(runtime).wishes).toEqual(['dress_aurora', 'sofa', 'starry']);
    expect((await refused(dispatch(runtime, { type: 'AddWish', itemId: 'dress_purple' }))).code).toBe('LIMIT_EXCEEDED');
    expect((await refused(dispatch(runtime, { type: 'AddWish', itemId: 'dress_pink' }))).code).toBe('ALREADY_DONE');
    expect((await refused(dispatch(runtime, { type: 'AddWish', itemId: 'nosuch' }))).code).toBe('NOT_FOUND');
    await must(dispatch(runtime, { type: 'RemoveWish', itemId: 'sofa' }));
    expect(viewOf(runtime).wishes).toEqual(['dress_aurora', 'starry']);
  });

  it('买一件心爱的东西 → 回小屋穿上 / 摆出来：故事完成，15 币 1 星章', async () => {
    const runtime = await makeCharacter();
    await reachDecorStory(runtime);
    expect(viewOf(runtime).stories[0]).toMatchObject({ id: 'story_first_decor', step: { type: 'visit' }, scene: 'shop' });
    await must(dispatch(runtime, { type: 'SceneEntered', scene: 'shop' }));
    expect(viewOf(runtime).stories[0]!.step.type).toBe('buy');
    await must(dispatch(runtime, { type: 'BuyItem', requestId: 'd-1', itemId: 'blush_lavender' }));
    expect(viewOf(runtime).coins).toBe(52 - 6);
    expect(viewOf(runtime).stories[0]).toMatchObject({ step: { type: 'visit' }, scene: 'home' });
    // 自带的免费物品不算「用上新买的东西」；而且要先回到小屋
    await must(dispatch(runtime, { type: 'SetOutfit', slot: 'dress', itemId: 'dress_yellow' }));
    expect(viewOf(runtime).stories[0]!.step.type).toBe('visit');
    await must(dispatch(runtime, { type: 'SceneEntered', scene: 'home' }));
    expect(viewOf(runtime).stories[0]!.step.type).toBe('use');
    await must(dispatch(runtime, { type: 'SetOutfit', slot: 'blush', itemId: 'blush_lavender' }));
    const view = viewOf(runtime);
    expect(view.stories).toEqual([]);
    expect(view.coins).toBe(46 + 15);
    expect(view.stars).toBe(2);
    expect(view.stickers).toEqual(['st_first_order', 'st_first_decor']);
    expect(view.look.outfit.blush).toBe('blush_lavender');
    expect(runtime.currentState!.progress.claimed).toEqual(['pet:first:pet', 'story:story_new_home', 'story:story_new_home_dress', 'story:story_first_decor']);
  });
});

describe('家长设置与时长', () => {
  it('设置逐项校验：合法的生效，非法的忽略', async () => {
    const runtime = await makeCharacter();
    await must(dispatch(runtime, { type: 'UpdateSettings', patch: { curriculum: 'g1', restMinutes: 20.7, sound: false, tierCap: { en: 2, math: 99 } } as never }));
    expect(viewOf(runtime).settings).toMatchObject({ curriculum: 'g1', restMinutes: 20, sound: false, tierCap: { en: 2, math: 5 } });
    const before = runtime.currentState!.settings;
    await must(dispatch(runtime, { type: 'UpdateSettings', patch: { curriculum: 'x', parentPin: '12a34', skillWhitelist: ['math.count', 'nosuch'] } as never }));
    const after = viewOf(runtime).settings;
    expect(after.curriculum).toBe('g1');
    expect(after.parentPin).toBe('1234');
    expect(after.skillWhitelist).toEqual(['math.count']);
    // 白名单里没有英语：英语委托整个不开放
    expect((await refused(dispatch(runtime, { type: 'AcceptChallenge', templateId: 'salon.listen.phrase', tier: 2 }))).code).toBe('NOT_ALLOWED');
    expect((await refused(dispatch(runtime, { type: 'AcceptChallenge', templateId: 'salon.listen.word', tier: 1 }))).code).toBe('NOT_ALLOWED');
    // 把英语放回白名单：没开放的档照样不能选
    await must(dispatch(runtime, { type: 'UpdateSettings', patch: { skillWhitelist: [] } }));
    expect((await refused(dispatch(runtime, { type: 'AcceptChallenge', templateId: 'salon.listen.phrase', tier: 2 }))).code).toBe('NOT_UNLOCKED');
    // 家长把英语上限降到 D1
    await must(dispatch(runtime, { type: 'UpdateSettings', patch: { tierCap: { en: 1, math: 5 } } }));
    expect(viewOf(runtime).settings.tierCap).toEqual({ en: 1, math: 5 });
    expect(before.sound).toBe(false);
  });

  it('游戏时长只累加正数，单次有上限', async () => {
    const runtime = await makeCharacter();
    await must(dispatch(runtime, { type: 'TrackTime', ms: 30_000 }));
    await must(dispatch(runtime, { type: 'TrackTime', ms: -5 }));
    await must(dispatch(runtime, { type: 'TrackTime', ms: 0 }));
    await must(dispatch(runtime, { type: 'TrackTime', ms: 3_600_000 }));
    expect(runtime.currentState!.progress.playMs).toBe(30_000 + 60_000);
  });
});

describe('持久化与隔离', () => {
  it('换一个运行时（相当于刷新页面）后状态原样恢复，包括做到一半的委托', async () => {
    const repository = new MemoryRepository();
    const first = await makeCharacter({ repository });
    await reachDecorStory(first);
    await must(dispatch(first, { type: 'AcceptChallenge', templateId: 'bakery.count.top_up', tier: 1 }));
    const instance = first.currentState!.challenges.active!;
    const fruit = (instance.goals[0] as Extract<GoalSnapshot, { kind: 'countObjects' }>).targets[0]!.item;
    await must(dispatch(first, { type: 'SubmitStep', instanceId: instance.id, goalId: 'g1', input: { type: 'add', tray: 't1', item: fruit } }));

    const second = await makeRuntime({ repository });
    expect(second.store.get().characterId).toBe(first.store.get().characterId);
    const restored = viewOf(second);
    expect(restored.coins).toBe(viewOf(first).coins);
    expect(restored.challenge).toEqual(viewOf(first).challenge);
    expect(restored.stories.map((story) => [story.id, story.stepIndex])).toEqual([['story_first_decor', 0]]);
    expect(restored.room).toEqual(viewOf(first).room);
    expect(restored.settings).toEqual(viewOf(first).settings);
    // 接着做：还能继续放
    await must(dispatch(second, { type: 'SubmitStep', instanceId: instance.id, goalId: 'g1', input: { type: 'add', tray: 't1', item: fruit } }));
  });

  it('不同角色互不影响', async () => {
    const runtime = await makeCharacter({ nickname: '甲' });
    await must(dispatch(runtime, { type: 'InteractPet', action: 'pet' }));
    const first = viewOf(runtime);
    await must(runtime.createCharacter({ nickname: '乙', look: null, pet: { kind: 'rabbit', name: '棉花' } }));
    expect(viewOf(runtime).coins).toBe(25);
    await must(runtime.selectCharacter(first.id));
    expect(viewOf(runtime).coins).toBe(27);
    // 删除当前角色
    await must(runtime.deleteCharacter(first.id));
    expect(runtime.store.get().characterId).toBeNull();
    expect(runtime.store.get().characters.map((character) => character.nickname)).toEqual(['乙']);
  });
});

/**
 * 委托的生命周期（docs/9 §11.5、§12.2）：接单 → 逐步作答 → 提示 / 跳过 → 结算或取消。
 * 全部是纯函数：输入当前状态和命令，输出新状态。同一个实例只可能结算一次。
 */
import type { CommandContext, CommandOutcome } from '../api';
import type { ContentCatalog } from '../content/catalog';
import type { DomainEvent } from '../events';
import { fail, ok, type Result } from '../errors';
import { addCoins, rewardQuote, settleChallenge } from '../economy/rewards';
import { generateGoals } from '../generators';
import { preferEasier, recordEvidence } from '../learning/adaptive';
import { buildOffers, canAcceptTier } from '../learning/scope';
import type { Modality } from '../model/base';
import type { CharacterState } from '../model/state';
import { levelFromXP } from '../progression/levels';
import { deriveSeed, Rng } from '../rng';
import { advanceStories } from '../story/engine';
import type { ChallengeInstance, GoalSnapshot, StepInput, StepState } from './challenge';
import { MAX_HINT_LEVEL, SUBSTANTIVE_HINT_LEVEL, applyCountInput, countMatches, initialCountWorking, listenChoice, normalizeCountWorking } from './activities';

/** 水位之后允许同时挂着的稀疏关闭记录；超过时先结算或取消旧的委托 */
export const SPARSE_CLOSED_LIMIT = 8;
/** 最近关闭的委托保留多少份，用来给重复的结算请求返回原结果 */
export const KEEP_CLOSED = 8;

function outcome(state: CharacterState, reply: CommandOutcome['reply'], events: DomainEvent[] = []): CommandOutcome {
  return { state, reply, events };
}

function replaceStep(steps: readonly StepState[], index: number, step: StepState): StepState[] {
  return steps.map((entry, position) => (position === index ? step : entry));
}

function withSteps(state: CharacterState, instance: ChallengeInstance, steps: StepState[]): CharacterState {
  return { ...state, challenges: { ...state.challenges, active: { ...instance, steps } } };
}

function bump(metrics: Record<string, number>, key: string): Record<string, number> {
  return { ...metrics, [key]: (metrics[key] ?? 0) + 1 };
}

/** 从实例 ID 还原序号；不是这个格式时返回 null */
export function sequenceOfId(instanceId: string): number | null {
  if (!instanceId.startsWith('ch')) return null;
  const value = Number.parseInt(instanceId.slice(2), 36);
  return Number.isInteger(value) && value > 0 ? value : null;
}

function modalityFor(goal: GoalSnapshot, state: CharacterState, heardAudio: (instanceId: string, goalId: string) => boolean, instanceId: string): Modality {
  if (goal.kind !== 'listenSelect') return 'manipulation';
  // 家长选了「只读」或者当时没有声音：只能算阅读，不能算听力
  if (state.settings.englishMode === 'reading') return 'reading';
  return heardAudio(instanceId, goal.id) ? 'listening' : 'reading';
}

/** 这一步做对了：根据之前有没有错过、有没有看实质提示，决定是独立完成还是提示后完成 */
function solveStep(
  goal: GoalSnapshot,
  step: StepState,
  instance: ChallengeInstance,
  ctx: { state: CharacterState; heardAudio: (instanceId: string, goalId: string) => boolean },
): StepState {
  const result = step.wrongAttempts === 0 && !step.revealed ? 'independent' : 'hinted';
  return {
    ...step,
    status: 'solved',
    outcome: result,
    working: goal.kind === 'listenSelect' ? null : step.working,
    evidence: {
      goalId: goal.id,
      skillIds: goal.skillIds,
      tier: goal.tier,
      outcome: result,
      modality: modalityFor(goal, ctx.state, ctx.heardAudio, instance.id),
      fingerprint: goal.fingerprint,
      words: goal.words,
    },
  };
}

// ───────────────────────── 接单 ─────────────────────────

export function acceptChallenge(
  state: CharacterState,
  command: { templateId: string; tier: number; storyId?: string },
  ctx: CommandContext,
): Result<CommandOutcome> {
  const { catalog } = ctx;
  if (state.challenges.active) return fail('LIMIT_EXCEEDED', '先完成或者取消手头的那份委托吧');
  const template = catalog.challenges.get(command.templateId);
  if (!template) return fail('NOT_FOUND', '没有这份委托');
  if (!catalog.sceneImplemented(template.scene)) return fail('NOT_ALLOWED', '这个区域还没有开放');
  const gate = canAcceptTier(catalog, state.settings, state.learning, template, command.tier);
  if (!gate.ok) return gate;
  if (state.progress.closedAfter.length >= SPARSE_CLOSED_LIMIT) return fail('LIMIT_EXCEEDED', '先处理一下之前的委托');

  let storyId: string | null = null;
  if (command.storyId !== undefined) {
    const story = state.quests.stories[command.storyId];
    const step = story && catalog.stories.get(command.storyId)?.steps[story.stepIndex];
    if (!story || story.status !== 'active' || !step || step.type !== 'challenge' || step.template !== template.id) {
      return fail('NOT_ALLOWED', '这段故事现在不需要这份委托');
    }
    storyId = command.storyId;
  }

  // 接单时冻结：序号、种子、目标、报价。之后内容怎么更新，这份委托都按接单时的样子结算
  const sequence = state.progress.challengeSequence + 1;
  const seed = deriveSeed(state.profile.id, sequence, template.id, ctx.seedSalt ?? '');
  const npc = catalog.npcs.get(template.npc);
  const goals = generateGoals(template, catalog, new Rng(seed), npc?.look.outfit ?? {});
  const instance: ChallengeInstance = {
    id: `ch${sequence.toString(36)}`,
    sequence,
    templateId: template.id,
    scene: template.scene,
    professionId: template.profession,
    storyId,
    npc: template.npc,
    contentVersion: template.contentVersion,
    seed: seed.toString(36),
    tier: template.tier,
    quote: rewardQuote(catalog, template.tier, template.lengthFactor, storyId ? 'story' : 'standard'),
    goals,
    steps: goals.map((goal) => ({
      status: 'active',
      outcome: null,
      wrongAttempts: 0,
      hintLevel: 0,
      revealed: false,
      working: goal.kind === 'countObjects' ? initialCountWorking(goal) : null,
      evidence: null,
    })),
    status: 'active',
    acceptedAt: ctx.now,
    closedAt: null,
    settlement: null,
  };
  // 孩子主动挑了「复习」类（比推荐更简单）的委托：推荐档降一格，已开放的档不变
  const reason = storyId ? undefined : buildOffers(state, catalog, template.scene, ctx.now).find((offer) => offer.templateId === template.id)?.reason;
  const learning = reason === 'review' ? preferEasier(state.learning, template.skills) : state.learning;
  const next: CharacterState = {
    ...state,
    learning,
    progress: { ...state.progress, challengeSequence: sequence },
    challenges: { ...state.challenges, active: instance },
  };
  return ok(outcome(next, { type: 'Challenge', instanceId: instance.id }, [{ type: 'ChallengeAccepted', instanceId: instance.id }]));
}

// ───────────────────────── 作答 ─────────────────────────

interface ActiveRef {
  instance: ChallengeInstance;
  index: number;
  goal: GoalSnapshot;
  step: StepState;
}

/** 找到这份进行中的委托里指定的、还没做完的那一步；有序的委托只能做当前这一步 */
function activeStep(state: CharacterState, catalog: ContentCatalog, instanceId: string, goalId: string): Result<ActiveRef> {
  const instance = state.challenges.active;
  if (!instance || instance.id !== instanceId) {
    const closed = state.challenges.closed.find((entry) => entry.id === instanceId);
    return fail(closed ? 'ALREADY_DONE' : 'NOT_FOUND', closed ? '这份委托已经结束了' : '没有这份委托');
  }
  const index = instance.goals.findIndex((goal) => goal.id === goalId);
  if (index < 0) return fail('NOT_FOUND', '没有这一步');
  const step = instance.steps[index];
  if (step.status !== 'active') return fail('ALREADY_DONE', '这一步已经做完了');
  const current = instance.steps.findIndex((entry) => entry.status === 'active');
  if (catalog.challenges.get(instance.templateId)?.ordered && index !== current) return fail('NOT_ALLOWED', '先做前一步');
  return ok({ instance, index, goal: instance.goals[index], step });
}

export function submitStep(
  state: CharacterState,
  command: { instanceId: string; goalId: string; input: StepInput },
  ctx: CommandContext,
): Result<CommandOutcome> {
  const ref = activeStep(state, ctx.catalog, command.instanceId, command.goalId);
  if (!ref.ok) return ref;
  const { instance, index, goal, step } = ref.value;
  const events: DomainEvent[] = [];
  let steps = instance.steps;
  let correct = false;

  if (goal.kind === 'listenSelect') {
    if (command.input.type !== 'choose') return fail('INVALID_INPUT');
    const choice = listenChoice(goal, command.input.candidateId);
    if (!choice.considered) return fail('INVALID_INPUT', '这件不在候选里');
    correct = choice.correct;
    steps = correct
      ? replaceStep(steps, index, solveStep(goal, step, instance, { state, heardAudio: ctx.heardAudio }))
      : replaceStep(steps, index, { ...step, wrongAttempts: step.wrongAttempts + 1 });
  } else {
    const working = normalizeCountWorking(goal, step.working);
    if (command.input.type === 'submit') {
      correct = countMatches(goal, working);
      steps = correct
        ? replaceStep(steps, index, solveStep(goal, step, instance, { state, heardAudio: ctx.heardAudio }))
        : replaceStep(steps, index, { ...step, wrongAttempts: step.wrongAttempts + 1 });
    } else if (command.input.type === 'add' || command.input.type === 'remove') {
      const applied = applyCountInput(goal, working, command.input);
      if (applied.reject) return fail('INVALID_INPUT', '这样放不行，换个试试');
      // 每放一个、拿走一个都记下来，刷新之后现场还在；没变化时不写库
      if (!applied.changed) return ok(outcome(state, { type: 'Working', goalId: goal.id }));
      const updated = replaceStep(steps, index, { ...step, working: applied.working });
      return ok(outcome(withSteps(state, instance, updated), { type: 'Working', goalId: goal.id }));
    } else {
      return fail('INVALID_INPUT');
    }
  }
  events.push({ type: 'StepAnswer', instanceId: instance.id, goalId: goal.id, correct, solved: correct, skipped: false });
  return ok(outcome(withSteps(state, instance, steps), { type: 'Step', goalId: goal.id, correct, solved: correct, skipped: false }, events));
}

// ───────────────────────── 提示与跳过 ─────────────────────────

/**
 * 提示阶梯：1 重复指令 → 2 高亮相关区域 → 3 中文意思（或图示分组）→ 4 示范一步 → 5 一起完成。
 * 3 级起是实质提示，之后做对只算「提示后完成」。
 */
export function requestHint(state: CharacterState, command: { instanceId: string; goalId: string }, ctx: CommandContext): Result<CommandOutcome> {
  const ref = activeStep(state, ctx.catalog, command.instanceId, command.goalId);
  if (!ref.ok) return ref;
  const { instance, index, goal, step } = ref.value;
  const level = Math.min(MAX_HINT_LEVEL, step.hintLevel + 1);
  let next: StepState = { ...step, hintLevel: level, revealed: step.revealed || level >= SUBSTANTIVE_HINT_LEVEL };
  if (level === 4) {
    // 示范一个步骤：听选划掉一个错误选项；数物代放一个该放的
    if (goal.kind === 'listenSelect') {
      const hidden = new Set<string>(Array.isArray(step.working) ? (step.working as unknown[]).filter((entry): entry is string => typeof entry === 'string') : []);
      const wrong = goal.candidates.find((candidate) => !goal.correct.includes(candidate) && !hidden.has(candidate));
      if (wrong) hidden.add(wrong);
      next = { ...next, working: [...hidden] };
    } else {
      const working = normalizeCountWorking(goal, step.working);
      const pending = goal.targets.find((target) => (working.counts[`${target.tray}/${target.item}`] ?? 0) < target.count);
      if (pending) {
        const applied = applyCountInput(goal, working, { type: 'add', tray: pending.tray, item: pending.item });
        if (applied.changed) next = { ...next, working: applied.working };
      }
    }
  } else if (level === MAX_HINT_LEVEL) {
    next = solveStep(goal, next, instance, { state, heardAudio: ctx.heardAudio });
  }
  const events: DomainEvent[] = [{ type: 'HintUsed', instanceId: instance.id, goalId: goal.id, level }];
  if (next.status === 'solved') events.push({ type: 'StepAnswer', instanceId: instance.id, goalId: goal.id, correct: true, solved: true, skipped: false });
  return ok(outcome(withSteps(state, instance, replaceStep(instance.steps, index, next)), { type: 'Hint', goalId: goal.id, level }, events));
}

/** 跳过这一步。不算熟练、不参与降档，但也绝不算独立完成；证据照记，结果记为 skipped */
export function skipStep(state: CharacterState, command: { instanceId: string; goalId: string }, ctx: CommandContext): Result<CommandOutcome> {
  const ref = activeStep(state, ctx.catalog, command.instanceId, command.goalId);
  if (!ref.ok) return ref;
  const { instance, index, goal } = ref.value;
  const step: StepState = {
    ...ref.value.step,
    status: 'skipped',
    evidence: {
      goalId: goal.id,
      skillIds: goal.skillIds,
      tier: goal.tier,
      outcome: 'skipped',
      modality: modalityFor(goal, state, ctx.heardAudio, instance.id),
      fingerprint: goal.fingerprint,
      words: goal.words,
    },
  };
  const events: DomainEvent[] = [{ type: 'StepAnswer', instanceId: instance.id, goalId: goal.id, correct: false, solved: false, skipped: true }];
  const reply: CommandOutcome['reply'] = { type: 'Step', goalId: goal.id, correct: false, solved: false, skipped: true };
  return ok(outcome(withSteps(state, instance, replaceStep(instance.steps, index, step)), reply, events));
}

// ───────────────────────── 结算与取消 ─────────────────────────

/** 关闭一份委托并推进水位：不超过水位的序号永远不能再结算 */
function closeInstance(state: CharacterState, instance: ChallengeInstance): CharacterState {
  const progress = state.progress;
  let closedThrough = progress.closedThrough;
  const sparse = new Set(progress.closedAfter);
  if (instance.sequence > closedThrough) sparse.add(instance.sequence);
  while (sparse.has(closedThrough + 1)) {
    sparse.delete(closedThrough + 1);
    closedThrough += 1;
  }
  const closed = [...state.challenges.closed.filter((entry) => entry.id !== instance.id), instance].slice(-KEEP_CLOSED);
  return {
    ...state,
    challenges: { active: null, closed },
    progress: { ...progress, closedThrough, closedAfter: [...sparse].sort((a, b) => a - b) },
  };
}

export function completeChallenge(state: CharacterState, command: { instanceId: string }, ctx: CommandContext): Result<CommandOutcome> {
  const { catalog } = ctx;
  const active = state.challenges.active;
  if (!active || active.id !== command.instanceId) {
    // 重复的结算请求：返回原结果，不再加钱、不再记证据
    const closed = state.challenges.closed.find((entry) => entry.id === command.instanceId);
    if (closed && closed.status === 'completed' && closed.settlement) {
      return ok(outcome(state, { type: 'Settlement', instanceId: closed.id, settlement: closed.settlement, replay: true }));
    }
    return fail(closed ? 'ALREADY_DONE' : 'NOT_FOUND', closed ? '这份委托已经取消了' : '没有这份委托');
  }
  const sequence = sequenceOfId(active.id);
  if (sequence !== null && (sequence <= state.progress.closedThrough || state.progress.closedAfter.includes(sequence))) {
    return fail('ALREADY_DONE', '这份委托已经结算过了');
  }
  if (active.steps.some((step) => step.status === 'active')) return fail('NOT_ALLOWED', '还有步骤没有做完，可以请提示，或者跳过它');

  const economy = catalog.economy;
  const template = catalog.challenges.get(active.templateId);
  const events: DomainEvent[] = [];
  const settlement = settleChallenge(economy, active.steps, active.quote);
  const professionId = active.professionId;
  const townBefore = levelFromXP(state.progress.townXP, economy.townLevel).level;
  const professionBefore = professionId ? levelFromXP(state.progress.professionXP[professionId] ?? 0, economy.professionLevel).level : 1;

  let metrics = bump(state.progress.metrics, 'orders');
  const subject = catalog.families.get(template?.skills[0] ?? '')?.subject ?? 'math';
  metrics = bump(metrics, `orders:${subject}`);

  // 只有「委托自己发钱」的那种才动钱包和经验；故事里的委托由故事发
  const pays = active.quote.owner === 'standard';
  let next: CharacterState = {
    ...state,
    inventory: pays ? addCoins(state.inventory, settlement.coins) : state.inventory,
    progress: {
      ...state.progress,
      townXP: state.progress.townXP + settlement.townXP,
      professionXP: professionId ? { ...state.progress.professionXP, [professionId]: (state.progress.professionXP[professionId] ?? 0) + settlement.professionXP } : state.progress.professionXP,
      metrics,
    },
  };

  // 学习证据：按技能族去重后各更新一次；单词另外记一份
  const evidence = active.steps.flatMap((step) => (step.evidence ? [step.evidence] : []));
  const recorded = recordEvidence(next.learning, evidence, catalog, ctx.now);
  next = { ...next, learning: recorded.learning };
  for (const change of recorded.changes) {
    events.push(
      change.kind === 'unlock' ? { type: 'TierUnlocked', skillId: change.skillId, tier: change.tier } : { type: 'TierRecommendedDown', skillId: change.skillId, tier: change.tier },
    );
  }
  let wordMetrics = next.progress.metrics;
  for (const step of evidence) {
    if (step.outcome !== 'independent') continue;
    for (const word of step.words) wordMetrics = bump(wordMetrics, `word:${word}`);
  }
  if (wordMetrics !== next.progress.metrics) next = { ...next, progress: { ...next.progress, metrics: wordMetrics } };

  next = closeInstance(next, { ...active, status: 'completed', closedAt: ctx.now, settlement });

  // 故事里的委托：把这一段故事往前推一格（奖励由故事发，只发一次）
  if (active.storyId) {
    next = advanceStories(next, catalog, events, (step) => step.type === 'challenge' && step.template === active.templateId, active.storyId);
  }

  const townAfter = levelFromXP(next.progress.townXP, economy.townLevel).level;
  if (townAfter > townBefore) events.push({ type: 'LevelUp', kind: 'town', professionId: null, level: townAfter });
  if (professionId) {
    const after = levelFromXP(next.progress.professionXP[professionId] ?? 0, economy.professionLevel).level;
    if (after > professionBefore) events.push({ type: 'LevelUp', kind: 'profession', professionId, level: after });
  }
  events.push({ type: 'ChallengeSettled', instanceId: active.id, settlement, levelBefore: townBefore });
  return ok(outcome(next, { type: 'Settlement', instanceId: active.id, settlement, replay: false }, events));
}

/** 取消：未完成就退出，什么也不发 */
export function cancelChallenge(state: CharacterState, command: { instanceId: string }, ctx: CommandContext): Result<CommandOutcome> {
  const active = state.challenges.active;
  if (!active || active.id !== command.instanceId) return fail('NOT_FOUND', '没有这份进行中的委托');
  return ok(outcome(closeInstance(state, { ...active, status: 'cancelled', closedAt: ctx.now }), { type: 'Cancelled', instanceId: active.id }));
}

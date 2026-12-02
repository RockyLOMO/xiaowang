/**
 * S1 的角色：兔兔、小熊。四个图层（耳朵 → 身体 → 表情 → 胳膊）各是一张图，同一张画布、同一个脚点，叠在一起就是对齐的。
 * 换表情只换最上面三张图，身体不动——所以不能把背景和表情合成一张不会变的图（docs/14 第 6.2 节）。
 *
 * 游戏里的居民按物种对应：rabbit → 兔兔，bear → 小熊。别的物种暂时走原版头像（renderers/npcs.ts），不硬改成兔兔。
 */
import type { S1CharacterId, S1Expression } from '../../../art-src/s1/palette.mjs';
import { S1_CHARACTER, s1CharacterAsset, s1Img, s1Preload, s1Url } from './assets';

export type S1Mood = S1Expression;

/** 这个物种有没有 S1 的角色图；有就返回对应的角色。对应关系写在素材清单里（生成 S1 素材的脚本给的），这里不另写一份 */
export const s1CharacterFor = (species: string): S1CharacterId | undefined => S1_CHARACTER.species[species];

type MoodLayer = 'ears' | 'face' | 'arms';

export class S1Character {
  readonly el: HTMLElement;
  private readonly layers: Record<MoodLayer | 'body', HTMLImageElement>;
  private mood: S1Mood;

  constructor(
    private readonly who: S1CharacterId,
    private readonly base: string,
    opts: { label?: string; className?: string; mood?: S1Mood } = {},
  ) {
    const [w, h] = S1_CHARACTER.canvas;
    this.mood = opts.mood ?? 'expectant';
    this.el = document.createElement('span');
    this.el.className = `s1-char s1-char-${who}${opts.className ? ` ${opts.className}` : ''}`;
    // 长宽比跟着画布走：外面只要设高度
    this.el.style.aspectRatio = `${w} / ${h}`;
    this.el.setAttribute('role', 'img');
    this.el.setAttribute('aria-label', opts.label ?? '');
    const img = (layer: string): HTMLImageElement => {
      const node = s1Img(base, s1CharacterAsset(who, layer));
      node.classList.add('s1-char-layer');
      return node;
    };
    this.layers = { ears: img(`ears.${this.mood}`), body: img('body'), face: img(`face.${this.mood}`), arms: img(`arms.${this.mood}`) };
    this.el.append(this.layers.ears, this.layers.body, this.layers.face, this.layers.arms);
  }

  /** 换表情：只换耳朵、脸、胳膊三张图 */
  setMood(mood: S1Mood): void {
    if (mood === this.mood) return;
    this.mood = mood;
    for (const layer of ['ears', 'face', 'arms'] as const) this.layers[layer].src = s1Url(this.base, s1CharacterAsset(this.who, `${layer}.${mood}`));
  }

  get currentMood(): S1Mood {
    return this.mood;
  }

  /** 把另外的表情也先解码好，换表情时就不会先空一下 */
  preload(moods: S1Mood[]): Promise<void> {
    return s1Preload(this.base, moods.flatMap((m) => (['ears', 'face', 'arms'] as const).map((layer) => s1CharacterAsset(this.who, `${layer}.${m}`))));
  }
}

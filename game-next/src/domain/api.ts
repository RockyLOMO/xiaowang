/**
 * 命令和回复的类型定义。视图只读快照、提交命令；这里列出的就是视图能做的全部事情。
 * 命令里没有金额、没有「是否独立完成」这类结论字段。
 */
import type { ContentCatalog } from './content/catalog';
import type { SceneId } from './model/base';
import type { Appearance, Slot } from './model/look';
import type { CharacterState, Settings } from './model/state';
import type { DomainEvent } from './events';
import type { Settlement, StepInput } from './tasks/challenge';

export type Command =
  | { type: 'SceneEntered'; scene: SceneId }
  | { type: 'UpdateSettings'; patch: Partial<Settings> }
  | { type: 'TrackTime'; ms: number }
  | { type: 'SetOutfit'; slot: Slot; itemId: string }
  | { type: 'SetAppearance'; appearance: Partial<Appearance> }
  | { type: 'PlaceFurniture'; instanceId: string; x: number; y: number; rotation: number }
  | { type: 'StoreFurniture'; instanceId: string }
  | { type: 'InteractPet'; action: string }
  | { type: 'SetPetAccessory'; itemId: string }
  | { type: 'BuyItem'; requestId: string; itemId: string }
  | { type: 'AddWish'; itemId: string }
  | { type: 'RemoveWish'; itemId: string }
  | { type: 'StoryTalkDone'; storyId: string }
  | { type: 'StoryChoice'; storyId: string; option: number }
  | { type: 'SkipStory'; storyId: string }
  | { type: 'AcceptChallenge'; templateId: string; tier: number; storyId?: string }
  | { type: 'SubmitStep'; instanceId: string; goalId: string; input: StepInput }
  | { type: 'RequestHint'; instanceId: string; goalId: string }
  | { type: 'SkipStep'; instanceId: string; goalId: string }
  | { type: 'CompleteChallenge'; instanceId: string }
  | { type: 'CancelChallenge'; instanceId: string };

export type CommandReply =
  | { type: 'Ignored' }
  | { type: 'Look' }
  | { type: 'Furniture' }
  | { type: 'Pet'; action: string; coins: number }
  | { type: 'Bought'; itemId: string; price: number; replay: boolean }
  | { type: 'Challenge'; instanceId: string }
  | { type: 'Working'; goalId: string }
  | { type: 'Step'; goalId: string; correct: boolean; solved: boolean; skipped: boolean }
  | { type: 'Hint'; goalId: string; level: number }
  | { type: 'Settlement'; instanceId: string; settlement: Settlement; replay: boolean }
  | { type: 'Cancelled'; instanceId: string }
  | { type: 'Story'; storyId: string };

/** 一条命令处理完的结果：新的状态（未改动的部分和旧状态共享引用）、给界面的回复、提交后要广播的事件 */
export interface CommandOutcome {
  state: CharacterState;
  reply: CommandReply;
  events: DomainEvent[];
}

export interface CommandContext {
  catalog: ContentCatalog;
  now: number;
  /** 测试或调试时固定的随机盐；正常运行时为 null */
  seedSalt: string | null;
  /**
   * 这份委托的这一步，孩子是不是真的听到了声音。由应用层根据音频实际播放的结果提供；
   * 领域层据此决定证据记听力还是阅读。
   */
  heardAudio: (instanceId: string, goalId: string) => boolean;
}

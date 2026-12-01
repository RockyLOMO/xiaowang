/** 领域事件：命令提交成功之后，由应用层广播给界面做庆祝动画、提示等。界面不能靠这些事件再改状态。 */
import type { Tier } from './model/base';
import type { Settlement } from './tasks/challenge';

export type DomainEvent =
  | { type: 'StoryStep'; storyId: string; stepIndex: number }
  | { type: 'StoryDone'; storyId: string; title: string; coins: number; stars: number; sticker?: string }
  | { type: 'StorySkipped'; storyId: string }
  | { type: 'StoryChosen'; storyId: string; option: number }
  | { type: 'ChallengeAccepted'; instanceId: string }
  | { type: 'StepAnswer'; instanceId: string; goalId: string; correct: boolean; solved: boolean; skipped: boolean }
  | { type: 'HintUsed'; instanceId: string; goalId: string; level: number }
  | { type: 'ChallengeSettled'; instanceId: string; settlement: Settlement; levelBefore: number }
  | { type: 'LevelUp'; kind: 'town' | 'profession'; professionId: string | null; level: number }
  | { type: 'TierUnlocked'; skillId: string; tier: Tier }
  | { type: 'TierRecommendedDown'; skillId: string; tier: Tier }
  | { type: 'Purchase'; itemId: string; price: number }
  | { type: 'PetReaction'; action: string; coins: number };

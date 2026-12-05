/**
 * 测试用的存档包和图片：和服务端校验用的是同一份格式（shared/save-schema.ts），不经过游戏代码。
 */
import { createHash } from 'node:crypto';
export const OUTFIT = {
  hairStyle: 'hair_long',
  hairColor: 'hairc_yellow',
  dress: 'dress_pink',
  shoes: 'shoes_pink',
  crown: 'crown_gold',
  bag: 'bag_none',
  wings: 'wings_none',
  wand: 'wand_none',
  lips: 'lips_natural',
  blush: 'blush_pink',
  eyeshadow: 'eyes_none',
};

/** 一个最小的合法角色存档包。mutate 可以改里面的内容（用来制造冲突、错误） */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function makeBundle(characterId = 'c1', mutate: (profile: any) => void = () => {}): any {
  const id = characterId;
  const profile = {
    profile: { characterId: id, nickname: '小莓', appearance: { skin: 'peach', eyes: 'violet' }, outfit: { ...OUTFIT }, themeId: 'strawberry', createdAt: 1, updatedAt: 1, lastScene: 'home', tutorialDone: false, revision: 1, schemaVersion: 1 },
    progress: { characterId: id, unlocks: [], storyFlags: {}, milestones: [], claimedEventIds: [], stickers: [], discovered: [], visited: {}, wishCursor: 0, metrics: {}, compat: { unknownItemIds: [] } },
    inventory: { characterId: id, coins: 25, stars: 0, ownedItems: [], ownedThemes: [], furniture: [], recipes: [], presets: [], customRecipes: [] },
    rooms: [{ roomId: `${id}:home`, characterId: id, themeId: 'strawberry', furniture: [], ambience: { time: 'day', weather: 'sunny' }, petSpot: { kind: 'floor', x: 0.5, y: 0.86 }, layouts: [] }],
    pet: { characterId: id, kind: 'rabbit', name: '棉花糖', accessory: 'petacc_none', affinity: 0, mood: 80, firstActions: [], unlockedActions: ['feed'], favoriteFound: false, sleeping: false },
    npcs: { characterId: id, outfits: {}, friendship: {}, flags: {} },
    quests: [],
    album: [],
    learning: { characterId: id, skills: {}, levels: {}, streaks: {}, recent: [] },
    settings: { characterId: id, sound: true, bgm: true, motion: true, voice: true, restMinutes: 15, curriculum: 'both', subjectRatio: 'even', parentPin: '', languageMode: 'en-zh', actionVoice: true, chineseNarration: false, voiceEn: 'cori-bright', voiceFallback: true },
    garden: { characterId: id, plots: [0, 1, 2, 3].map((plot) => ({ id: plot, flower: null, stage: 0 })), flowers: {}, bouquets: 0 },
  };
  mutate(profile);
  return { format: 'dreamtown-save', formatVersion: 2, exportedAt: '2026-12-05T00:00:00.000Z', app: { schemaVersion: 1, contentVersion: 'test' }, profiles: [profile] };
}

/** 1×1 的 PNG */
export const PNG_1X1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
export const sha256Hex = (data: Buffer | string): string => createHash('sha256').update(data).digest('hex');

/** 另一张合法的 PNG（文件头里的宽高不同，内容和哈希也就不同）。服务端只检查文件头，不解码整张图 */
export function pngWith(width: number, height: number): Buffer {
  const bytes = Buffer.from(PNG_1X1);
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return bytes;
}

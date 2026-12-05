import type { Content } from '../core/content';
import type { LoadTask, ResourceLoader } from './preload';

/**
 * 本次游玩要预加载的文件：选中声音包里全部已入库的音频，以及清单里其他有路径的素材（图片等）。
 * 声音包用「文本哈希 + 生成签名」做版本：内容或生成参数没变的片段命中缓存，不会重新下载。
 */
export function packTasks(content: Content, voiceId: string): LoadTask[] {
  const tasks: LoadTask[] = [];
  for (const asset of content.manifest.assets) {
    if (asset.status !== 'ready' || !asset.path) continue;
    if (asset.type === 'audio') {
      if (voiceId && asset.voice === voiceId) tasks.push({ path: asset.path, bytes: asset.bytes ?? 0, version: `${asset.hash ?? ''}${asset.gen ?? ''}${asset.version}`, kind: 'voice' });
    } else if (asset.type === 'image') {
      tasks.push({ path: asset.path, bytes: 0, version: asset.version, kind: 'file' });
    }
  }
  return tasks;
}

/** 清理旧缓存时要保留的键：所有可用声音包的音频，以及其他文件素材。只清本游戏缓存里不在这里的键 */
export function keepKeys(content: Content, loader: ResourceLoader): Set<string> {
  const keep = new Set<string>();
  for (const voice of content.voices()) for (const task of packTasks(content, voice.id)) keep.add(loader.keyOf(task.path, task.version));
  for (const task of packTasks(content, '')) keep.add(loader.keyOf(task.path, task.version));
  return keep;
}

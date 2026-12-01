// 音效合成：读 art-src/audio/sfx.json 里的定义，用本机的 ffmpeg 合成成 MP3。
// 全部是程序合成的原创音效，不含任何第三方音频。
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

/** @returns {Promise<Array<{ id: string, seconds: number, expr: string }>>} */
export async function readSfx(root) {
  const file = JSON.parse(await readFile(path.join(root, 'art-src', 'audio', 'sfx.json'), 'utf8'));
  return file.sfx;
}

/**
 * 合成全部音效到 outDir/<id>.mp3。
 * @param ffmpeg ffmpeg 可执行文件
 * @returns 生成的文件名
 */
export function generateSfx(ffmpeg, definitions, outDir) {
  const files = [];
  for (const sfx of definitions) {
    const file = path.join(outDir, `${sfx.id}.mp3`);
    execFileSync(
      ffmpeg,
      [
        '-y',
        '-loglevel',
        'error',
        '-f',
        'lavfi',
        '-i',
        `aevalsrc=exprs='${sfx.expr}':s=44100:d=${sfx.seconds}`,
        // 末尾 30 毫秒淡出，避免爆音
        '-af',
        `afade=t=out:st=${Math.max(0, sfx.seconds - 0.03).toFixed(3)}:d=0.03`,
        '-codec:a',
        'libmp3lame',
        '-b:a',
        '64k',
        '-ar',
        '22050',
        '-ac',
        '1',
        file,
      ],
      { stdio: ['ignore', 'ignore', 'pipe'] },
    );
    files.push(`${sfx.id}.mp3`);
  }
  return files;
}

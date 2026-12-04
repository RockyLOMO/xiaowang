"""Piper 批量合成：一次加载模型，把任务清单里的每段英文写成一个 wav。

用法：python scripts/piper-batch.py <model.onnx> <length_scale> <jobs.json> <out_dir>
jobs.json：[{"id": "apple", "text": "apple"}, ...]；输出 <out_dir>/<id>.wav。
由 scripts/gen-voice.mjs 通过 `uvx --from piper-tts==<版本> python` 调用。
"""
import json
import sys
import wave
from pathlib import Path

try:
    from piper import PiperVoice, SynthesisConfig
except ImportError:  # piper 2.0 起模块名改为 piper_tts
    from piper_tts import PiperVoice, SynthesisConfig


def main() -> int:
    if len(sys.argv) != 5:
        print(__doc__, file=sys.stderr)
        return 2
    model, length_scale, jobs_path, out_dir = sys.argv[1], float(sys.argv[2]), Path(sys.argv[3]), Path(sys.argv[4])
    out_dir.mkdir(parents=True, exist_ok=True)
    jobs = json.loads(jobs_path.read_text(encoding="utf-8"))
    voice = PiperVoice.load(model)
    config = SynthesisConfig(length_scale=length_scale)
    for done, job in enumerate(jobs, start=1):
        with wave.open(str(out_dir / f"{job['id']}.wav"), "wb") as wav_file:
            voice.synthesize_wav(job["text"], wav_file, syn_config=config)
        print(f"piper {done}/{len(jobs)}", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())

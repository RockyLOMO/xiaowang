"""Piper 批量合成：一次加载模型，把任务清单里的每段英文写成一个 wav。

用法：python scripts/piper-batch.py <model.onnx> <length_scale> <jobs.json> <out_dir>
jobs.json：[{"id": "apple", "text": "apple"}, ...]；输出 <out_dir>/<id>.wav。
由 scripts/gen-voice.mjs 通过 `uvx --from piper-tts==<版本> python` 调用。

推理后端默认用 CPU；环境变量 PIPER_ONNX_PROVIDER=dml 时用显卡（DirectML，不需要 CUDA）。
这时运行本脚本的是 gen-voice.mjs 准备好的环境（Piper + DirectML 版 onnxruntime）。
两种后端的输出一致：关掉随机噪声后逐样本比较，最大相差 0.018%（2026-12-06 实测）。
"""
import json
import os
import sys
import wave
from pathlib import Path

try:
    from piper_tts import PiperVoice, SynthesisConfig
    from piper_tts.config import PiperConfig
    from piper_tts.phonemize_espeak import ESPEAK_DATA_DIR
except ImportError:  # piper 2.0 之前还留着旧名字 piper
    from piper import PiperVoice, SynthesisConfig
    from piper.config import PiperConfig
    from piper.phonemize_espeak import ESPEAK_DATA_DIR


def load_voice(model: str) -> PiperVoice:
    """按环境变量 PIPER_ONNX_PROVIDER 选推理后端：cpu（默认）或 dml（显卡）。"""
    if os.environ.get("PIPER_ONNX_PROVIDER", "").lower() != "dml":
        return PiperVoice.load(model)
    import onnxruntime

    options = onnxruntime.SessionOptions()
    options.log_severity_level = 3  # 只报错误
    session = onnxruntime.InferenceSession(
        model,
        sess_options=options,
        providers=[("DmlExecutionProvider", {"device_id": 0}), "CPUExecutionProvider"],
    )
    print(f"providers: {session.get_providers()}", flush=True)
    with open(f"{model}.json", "r", encoding="utf-8") as config_file:
        config_dict = json.load(config_file)
    return PiperVoice(
        config=PiperConfig.from_dict(config_dict),
        session=session,
        espeak_data_dir=Path(ESPEAK_DATA_DIR),
    )


def main() -> int:
    if len(sys.argv) != 5:
        print(__doc__, file=sys.stderr)
        return 2
    model, length_scale, jobs_path, out_dir = sys.argv[1], float(sys.argv[2]), Path(sys.argv[3]), Path(sys.argv[4])
    out_dir.mkdir(parents=True, exist_ok=True)
    jobs = json.loads(jobs_path.read_text(encoding="utf-8"))
    voice = load_voice(model)
    config = SynthesisConfig(length_scale=length_scale)
    for done, job in enumerate(jobs, start=1):
        with wave.open(str(out_dir / f"{job['id']}.wav"), "wb") as wav_file:
            voice.synthesize_wav(job["text"], wav_file, syn_config=config)
        print(f"piper {done}/{len(jobs)}", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())

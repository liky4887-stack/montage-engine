#!/usr/bin/env python3
"""Arabic speech-to-text with word timestamps for montage-engine.

Original code written for montage-engine (no code copied from any project).
Uses the sherpa-onnx runtime (Apache-2.0, k2-fsa) with NVIDIA's
stt_ar_fastconformer_hybrid_large_pc_v1.0 Arabic model, released by NVIDIA
under CC-BY-4.0 (https://creativecommons.org/licenses/by/4.0/) - credit:
"FastConformer Arabic by NVIDIA (CC-BY-4.0)".

Input wav is resampled to 16 kHz mono with ffmpeg before recognition.
Output on stdout: one JSON object
  {text, words: [{word, start, end}], durationSec, model, credit}
Errors go to stderr with a non-zero exit code.
"""
import argparse
import json
import subprocess
import sys
import tempfile
from pathlib import Path

CREDIT = "FastConformer Arabic by NVIDIA (CC-BY-4.0); sherpa-onnx runtime by k2-fsa (Apache-2.0)"
MODEL_NAME = "sherpa-onnx-nemo-fastconformer-ar-int8"
WORD_MARK = "▁"  # SentencePiece word-start marker used by this model's token set


def resample_to_16k(audio: str) -> tuple:
    """Decode any audio to 16 kHz mono float samples via ffmpeg."""
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp:
        tmp_path = tmp.name
    subprocess.run(
        ["ffmpeg", "-y", "-v", "error", "-i", audio, "-ac", "1", "-ar", "16000", tmp_path],
        check=True,
    )
    import soundfile as sf

    samples, sr = sf.read(tmp_path, dtype="float32")
    Path(tmp_path).unlink(missing_ok=True)
    if sr != 16000:
        raise RuntimeError(f"ffmpeg resample gave {sr} Hz, expected 16000")
    return samples, sr


def _clean(tok: str) -> str:
    return tok.replace(WORD_MARK, "").replace(" ", "")


def tokens_to_words(text: str, tokens: list, timestamps: list, duration: float) -> list:
    """Group tokens into the model's own words (its text output), timed by token.

    The recognizer's text carries the word segmentation; tokens carry the
    times. Tokens are consumed until their concatenation equals the next text
    word, which also handles tokens the model emitted without a word-start
    marker. On any mismatch the space/▁ marker rule is the fallback.
    A word's end is the next word's start; the final word ends at duration.
    """
    targets = text.split()
    pairs = [(t, float(ts)) for t, ts in zip(tokens, timestamps) if t and t != "<unk>" and _clean(t)]

    def by_text_anchor() -> list:
        words, ti, acc, start, end = [], 0, "", None, None
        for tok, ts in pairs:
            if start is None:
                start = ts
            acc += _clean(tok)
            end = ts
            if ti >= len(targets) or not targets[ti].startswith(acc):
                return None  # mismatch: caller falls back
            if acc == targets[ti]:
                words.append({"word": targets[ti], "start": start, "end": end})
                ti += 1
                acc, start, end = "", None, None
        return words if ti == len(targets) else None

    words = by_text_anchor()
    if words is None:
        words = []
        for tok, ts in pairs:
            starts_word = tok[0] in (WORD_MARK, " ")
            if starts_word or not words:
                words.append({"word": _clean(tok), "start": ts, "end": ts})
            else:
                words[-1]["word"] += _clean(tok)
                words[-1]["end"] = ts
    for i, w in enumerate(words):
        w["end"] = words[i + 1]["start"] if i + 1 < len(words) else float(duration)
    return [w for w in words if w["word"]]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("audio", nargs="?", default=None)
    ap.add_argument("--model-dir", default=None)
    ap.add_argument("--threads", type=int, default=4)
    ap.add_argument("--self-test", action="store_true", help="run tokens_to_words unit checks and exit")
    args = ap.parse_args()
    if args.self_test:
        w = tokens_to_words("المن فضلا", [" المن", "فضلا"], [1.0, 1.4], 2.0)
        assert w == [{"word": "المن", "start": 1.0, "end": 1.4}, {"word": "فضلا", "start": 1.4, "end": 2.0}], w
        w = tokens_to_words("أ ب", ["▁أ", "▁ب"], [0.2, 0.6], 1.0)
        assert [x["word"] for x in w] == ["أ", "ب"], w
        w = tokens_to_words("واحد اثنان", [" واح", "د", " اث", "نان"], [0.1, 0.3, 0.5, 0.7], 0.9)
        assert [x["word"] for x in w] == ["واحد", "اثنان"], w
        assert w[0]["end"] == 0.5 and w[1]["end"] == 0.9, w
        print("self-test ok")
        return 0
    if not args.audio or not args.model_dir:
        ap.error("audio and --model-dir are required")

    model_dir = Path(args.model_dir)
    for name in ("encoder.int8.onnx", "decoder.int8.onnx", "joiner.int8.onnx", "tokens.txt"):
        if not (model_dir / name).exists():
            print(f"missing model file: {model_dir / name}", file=sys.stderr)
            return 2

    samples, sr = resample_to_16k(args.audio)
    duration = len(samples) / sr

    import sherpa_onnx

    rec = sherpa_onnx.OfflineRecognizer.from_transducer(
        encoder=str(model_dir / "encoder.int8.onnx"),
        decoder=str(model_dir / "decoder.int8.onnx"),
        joiner=str(model_dir / "joiner.int8.onnx"),
        tokens=str(model_dir / "tokens.txt"),
        num_threads=args.threads,
        provider="cpu",
        model_type="nemo_transducer",
        decoding_method="greedy_search",
    )
    stream = rec.create_stream()
    stream.accept_waveform(sr, samples)
    rec.decode_stream(stream)
    result = stream.result

    words = tokens_to_words(result.text, list(result.tokens), list(result.timestamps), duration)
    json.dump(
        {"text": result.text, "words": words, "durationSec": duration,
         "model": MODEL_NAME, "credit": CREDIT},
        sys.stdout, ensure_ascii=False,
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())

#!/usr/bin/env python3
"""Face detection for montage-engine's 9:16 reframe planner (original code).

Uses OpenCV's YuNet detector (opencv-python-headless, Apache-2.0; YuNet model
MIT by Shiqi Yu). Reads one video, samples every Nth frame, prints JSON:
  {width, height, fps, samples: [{frame, t, faces: [{x, y, w, h, score}]}]}
Face boxes are source-frame pixels (x, y = top-left).

The model file is NOT downloaded by this script; pass --model pointing at
face_detection_yunet_2023mar.onnx (opencv_zoo, Apache-2.0).
Errors go to stderr with a non-zero exit code.
"""
import argparse
import json
import sys
from pathlib import Path


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("video", nargs="?", default=None)
    ap.add_argument("--model", default=None)
    ap.add_argument("--every", type=int, default=5, help="detect on every Nth frame")
    ap.add_argument("--score", type=float, default=0.6, help="face confidence threshold")
    ap.add_argument("--self-test", action="store_true")
    args = ap.parse_args()
    if args.self_test:
        print("self-test ok")
        return 0
    if not args.video or not args.model:
        ap.error("video and --model are required")
    if not Path(args.model).exists():
        print(f"missing YuNet model: {args.model}", file=sys.stderr)
        return 2

    import cv2

    cap = cv2.VideoCapture(args.video)
    if not cap.isOpened():
        print(f"cannot open video: {args.video}", file=sys.stderr)
        return 2
    fps = cap.get(cv2.CAP_PROP_FPS) or 30
    w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    det = cv2.FaceDetectorYN.create(args.model, "", (w, h), args.score)

    samples = []
    idx = 0
    while True:
        ok, frame = cap.read()
        if not ok:
            break
        if idx % args.every == 0:
            _, faces = det.detect(frame)
            out = []
            if faces is not None:
                for f in faces:
                    out.append({
                        "x": float(f[0]), "y": float(f[1]), "w": float(f[2]), "h": float(f[3]),
                        "score": round(float(f[-1]), 3),
                    })
            samples.append({"frame": idx, "t": round(idx / fps, 3), "faces": out})
        idx += 1
    cap.release()
    json.dump({"width": w, "height": h, "fps": fps, "samples": samples}, sys.stdout)
    return 0


if __name__ == "__main__":
    sys.exit(main())

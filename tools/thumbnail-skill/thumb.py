#!/usr/bin/env python3
"""MrBeast-recipe thumbnail renderer for montage-engine (original code).

Recipe (owner instruction 2026-12-04): face close-up, high contrast, 2-4
word text, bright colours, simple background. Steps: grab one frame, find
the face with YuNet, crop tight on it (16:9, 1280x720), boost contrast and
saturation, vignette the edges, draw 1-2 lines of bold display text with a
heavy outline, one accent word in bright yellow.

Free tooling only: OpenCV (Apache-2.0) + YuNet model (MIT, Shiqi Yu,
opencv_zoo Apache-2.0) + Pillow (MIT-CMU). Font: Anton by Vernon Adams,
SIL OFL 1.1 - the font file is NEVER committed to any repo and NEVER
auto-downloaded by this script; pass --font pointing at a local copy and
the OFL text rides in the JSON credit.

Errors go to stderr with a non-zero exit code. JSON result on stdout.
"""
import argparse
import json
import math
import sys
from pathlib import Path

CREDIT = (
    "YuNet face detector by Shiqi Yu (MIT) via opencv_zoo (Apache-2.0); "
    "OpenCV (Apache-2.0); Pillow (MIT-CMU); Anton font by Vernon Adams (SIL OFL 1.1)"
)


def grab_frame(video: str, t: float):
    import cv2

    cap = cv2.VideoCapture(video)
    if not cap.isOpened():
        raise RuntimeError(f"cannot open video: {video}")
    cap.set(cv2.CAP_PROP_POS_MSEC, t * 1000.0)
    ok, frame = cap.read()
    cap.release()
    if not ok or frame is None:
        raise RuntimeError(f"no frame at t={t}")
    return frame


def biggest_face(frame, model: str, score_thr: float):
    import cv2

    h, w = frame.shape[:2]
    det = cv2.FaceDetectorYN.create(model, "", (w, h), score_threshold=score_thr)
    _, faces = det.detect(frame)
    if faces is None or len(faces) == 0:
        return None
    faces = sorted(faces, key=lambda f: f[2] * f[3], reverse=True)
    x, y, fw, fh, score = (float(faces[0][0]), float(faces[0][1]), float(faces[0][2]), float(faces[0][3]), float(faces[0][14]))
    return {"x": x, "y": y, "w": fw, "h": fh, "score": score}


def face_crop(frame, face, out_w=1280, out_h=720):
    """16:9 crop: face height ~1/3 of crop height, headroom above, centred
    on the face's horizontal third. No face -> centre crop."""
    h, w = frame.shape[:2]
    if face:
        ch = min(h, max(face["h"] * 3.2, face["h"] * 2.2))
        ch = min(ch, w * out_h / out_w)
        cx = face["x"] + face["w"] / 2
        top = face["y"] - ch * 0.28
        left = cx - ch * out_w / out_h / 2
    else:
        ch = min(h, w * out_h / out_w)
        top = (h - ch) / 2
        left = (w - ch * out_w / out_h) / 2
    cw = ch * out_w / out_h
    top = min(max(0.0, top), h - ch)
    left = min(max(0.0, left), w - cw)
    box = (int(left), int(top), int(cw), int(ch))
    crop = frame[box[1] : box[1] + box[3], box[0] : box[0] + box[2]]
    import cv2

    return cv2.resize(crop, (out_w, out_h), interpolation=cv2.INTER_CUBIC), box


def punch_up(img):
    """High contrast + bright colours: S-curve-ish gain, saturation boost,
    mild sharpen, edge vignette to simplify the background."""
    import cv2
    import numpy as np

    out = cv2.convertScaleAbs(img, alpha=1.12, beta=-14)  # contrast
    hsv = cv2.cvtColor(out, cv2.COLOR_BGR2HSV).astype("float32")
    hsv[..., 1] = np.clip(hsv[..., 1] * 1.15, 0, 255)  # saturation
    out = cv2.cvtColor(hsv.astype("uint8"), cv2.COLOR_HSV2BGR)
    blur = cv2.GaussianBlur(out, (0, 0), 2.0)
    out = cv2.addWeighted(out, 1.35, blur, -0.35, 0)  # sharpen
    h, w = out.shape[:2]
    y, x = np.mgrid[0:h, 0:w].astype("float32")
    d = np.sqrt(((x - w / 2) / (w / 2)) ** 2 + ((y - h / 2) / (h / 2)) ** 2)
    vig = np.clip(1.0 - 0.35 * np.clip(d - 0.55, 0, None), 0.0, 1.0)
    out = (out.astype("float32") * vig[..., None]).astype("uint8")
    return out


def has_arabic(text: str) -> bool:
    return any('\u0600' <= ch <= '\u06ff' for ch in text)


def draw_text(img, lines, font_path, accent_word, accent_color):
    from PIL import Image, ImageDraw, ImageFont

    import cv2

    pil = Image.fromarray(cv2.cvtColor(img, cv2.COLOR_BGR2RGB))
    W, H = pil.size
    draw = ImageDraw.Draw(pil)
    # Arabic lines are drawn shaped + right-to-left via libraqm
    # (direction="rtl", language="ar"). Each line is ONE draw call: splitting
    # Arabic words into separate runs would break letter shaping.
    rtl = has_arabic("".join(lines))
    kwargs = {"direction": "rtl", "language": "ar"} if rtl else {}
    size = int(H * 0.20)
    max_w = int(W * 0.92)
    while size > 40:
        font = ImageFont.truetype(font_path, size)
        if all(draw.textlength(line, font=font, **kwargs) <= max_w for line in lines):
            break
        size -= 4
    font = ImageFont.truetype(font_path, size)
    stroke = max(4, size // 14)
    line_h = int(size * 1.04)
    # bottom margin covers the line height AND Arabic descenders (ي/ج tails)
    y = H - int(H * 0.05) - line_h * len(lines) - int(size * 0.30)
    for line in lines:
        if rtl:
            x_right = int(W * 0.95)
            draw.text((x_right, y), line, font=font, fill=(255, 255, 255),
                      anchor="ra", stroke_width=stroke, stroke_fill=(0, 0, 0), **kwargs)
            if accent_word and accent_word in line.split():
                # accent (payoff, last word) sits at the LEFT end of the RTL
                # line: its right edge = x_right - width(everything before it)
                pre = line[: line.index(accent_word)]
                pre_w = draw.textlength(pre, font=font, **kwargs) if pre else 0
                draw.text((x_right - pre_w, y), accent_word, font=font, fill=accent_color,
                          anchor="ra", stroke_width=stroke, stroke_fill=(0, 0, 0), **kwargs)
        else:
            x = int(W * 0.05)
            if accent_word and accent_word in line.split():
                pre = line[: line.index(accent_word)]
                pre_w = draw.textlength(pre, font=font) if pre else 0
                if pre:
                    draw.text((x, y), pre, font=font, fill=(255, 255, 255),
                              stroke_width=stroke, stroke_fill=(0, 0, 0))
                aw_w = draw.textlength(accent_word, font=font)
                draw.text((x + pre_w, y), accent_word, font=font, fill=accent_color,
                          stroke_width=stroke, stroke_fill=(0, 0, 0))
                post = line[line.index(accent_word) + len(accent_word):]
                if post:
                    draw.text((x + pre_w + aw_w, y), post, font=font, fill=(255, 255, 255),
                              stroke_width=stroke, stroke_fill=(0, 0, 0))
            else:
                draw.text((x, y), line, font=font, fill=(255, 255, 255),
                          stroke_width=stroke, stroke_fill=(0, 0, 0))
        y += line_h
    return cv2.cvtColor(pil_to_bgr(pil), cv2.COLOR_RGB2BGR)


def pil_to_bgr(pil):
    import numpy as np
    return np.array(pil)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--video", required=True)
    ap.add_argument("--time", type=float, required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--font", required=True)
    ap.add_argument("--model", required=True)
    ap.add_argument("--line", action="append", default=[], help="text line (repeat, max 2)")
    ap.add_argument("--accent-word", default=None)
    ap.add_argument("--accent-color", default="#FFDD00")
    args = ap.parse_args()

    if not Path(args.font).exists():
        print(f"missing font: {args.font} - get Anton (SIL OFL 1.1) and pass --font; never commit it", file=sys.stderr)
        return 2
    if not Path(args.model).exists():
        print(f"missing YuNet model: {args.model}", file=sys.stderr)
        return 2
    if not 1 <= len(args.line) <= 2:
        print("pass 1-2 --line values", file=sys.stderr)
        return 2
    accent_rgb = tuple(int(args.accent_color.lstrip("#")[i : i + 2], 16) for i in (0, 2, 4))

    frame = grab_frame(args.video, args.time)
    # 0.85: thumbnails are unforgiving - a 0.7 "face" on video 4 was
    # a kettle. Rather miss the face (centre-crop fallback) than crop one.
    face = biggest_face(frame, args.model, 0.85)
    crop, box = face_crop(frame, face)
    out = punch_up(crop)
    out = draw_text(out, args.line, args.font, args.accent_word, accent_rgb)
    import cv2

    cv2.imwrite(args.out, out, [cv2.IMWRITE_JPEG_QUALITY, 92])
    print(json.dumps({
        "out": args.out,
        "face_found": face is not None,
        "crop_box": box,
        "lines": args.line,
        "credit": CREDIT,
    }))
    return 0


if __name__ == "__main__":
    sys.exit(main())

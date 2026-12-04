// 9:16 face-aware reframing (idea from the peakcut review, RESEARCH.md
// section C; original code): plan vertical crops that keep the speaker in
// frame. OFF BY DEFAULT - the owner's standing rule is original framing
// (EDITING.md); this runs only when a project opts in explicitly.
//
// Detection happens in tools/reframe-skill/reframe.py (OpenCV YuNet, local,
// free). This module turns detections into a crop plan: one box per segment,
// smoothed so the frame does not jitter, clamped inside the source.

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const run = promisify(execFile);

export const YUNET_MODEL = 'face_detection_yunet_2023mar.onnx';
export const YUNET_MODEL_URL =
  'https://github.com/opencv/opencv_zoo/raw/main/models/face_detection_yunet/face_detection_yunet_2023mar.onnx';
export const YUNET_CREDIT = 'YuNet by Shiqi Yu (MIT); OpenCV zoo (Apache-2.0)';

export type Face = { x: number; y: number; w: number; h: number; score: number };
export type FaceSample = { frame: number; t: number; faces: Face[] };
export type DetectionResult = { width: number; height: number; fps: number; samples: FaceSample[] };
export type CropBox = { x: number; y: number; w: number; h: number };
export type CropSegment = { fromSec: number; toSec: number; box: CropBox };

// Vertical crop geometry: widest 9:16 window that fits the source.
export function targetCrop(srcW: number, srcH: number, aspect = 9 / 16): CropBox {
  const w = Math.min(srcW, Math.round(srcH * aspect));
  const h = Math.min(srcH, Math.round(w / aspect));
  return { x: Math.round((srcW - w) / 2), y: Math.round((srcH - h) / 2), w, h };
}

// Where the faces are in one sample: score-weighted centre, or null.
export function faceAnchor(faces: Face[]): { cx: number; cy: number } | null {
  const big = faces.filter((f) => f.score >= 0.6);
  if (!big.length) return null;
  let sx = 0;
  let sy = 0;
  let sw = 0;
  for (const f of big) {
    sx += (f.x + f.w / 2) * f.score;
    sy += (f.y + f.h / 2) * f.score;
    sw += f.score;
  }
  return { cx: sx / sw, cy: sy / sw };
}

// Plans crop segments from samples. Boxes move only when the anchor moved at
// least deadbandPx from the current box centre, and are clamped to the frame.
// Samples with no usable face keep the previous box (or the centred default).
export function planCrops(
  src: { width: number; height: number },
  samples: FaceSample[],
  opts: { deadbandPx?: number } = {}
): CropSegment[] {
  const { deadbandPx = 40 } = opts;
  const base = targetCrop(src.width, src.height);
  const place = (cx: number, cy: number): CropBox => ({
    x: Math.min(Math.max(Math.round(cx - base.w / 2), 0), src.width - base.w),
    y: Math.min(Math.max(Math.round(cy - base.h / 2), 0), src.height - base.h),
    w: base.w,
    h: base.h,
  });
  const segments: CropSegment[] = [];
  let current: CropBox | null = null;
  for (const s of samples) {
    const anchor = faceAnchor(s.faces);
    const next: CropBox = anchor ? place(anchor.cx, anchor.cy) : current ?? { ...base };
    const moved =
      current === null ||
      Math.abs(next.x + next.w / 2 - (current.x + current.w / 2)) > deadbandPx ||
      Math.abs(next.y + next.h / 2 - (current.y + current.h / 2)) > deadbandPx;
    if (moved) {
      if (segments.length) segments[segments.length - 1].toSec = s.t; // old box holds until the new one starts
      segments.push({ fromSec: s.t, toSec: s.t, box: next });
      current = next;
    } else if (segments.length) {
      segments[segments.length - 1].toSec = s.t;
    }
  }
  return segments;
}

// One sendcmd-free render path: split into segments and crop each with its
// own filter; callers concat. Returns per-segment ffmpeg crop strings.
export function cropFilters(segments: CropSegment[]): string[] {
  return segments.map((s) => `crop=${s.box.w}:${s.box.h}:${s.box.x}:${s.box.y}`);
}

export function resolveYunetModel(env: NodeJS.ProcessEnv = process.env): string {
  return (
    env.MONTAGE_YUNET_MODEL?.trim() ||
    join(homedir(), '.cache', 'montage-engine', 'reframe', YUNET_MODEL)
  );
}

export async function detectFaces(
  videoPath: string,
  opts: { model?: string; every?: number; score?: number } = {}
): Promise<DetectionResult> {
  const model = opts.model ?? resolveYunetModel();
  if (!existsSync(model)) {
    throw new Error(`YuNet model missing at ${model}. Download ${YUNET_MODEL_URL} (${YUNET_CREDIT}).`);
  }
  const script = fileURLToPath(new URL('../../tools/reframe-skill/reframe.py', import.meta.url));
  const { stdout } = await run(
    'python3',
    [script, videoPath, '--model', model, '--every', String(opts.every ?? 5), '--score', String(opts.score ?? 0.6)],
    { maxBuffer: 64 * 1024 * 1024 }
  );
  return JSON.parse(stdout) as DetectionResult;
}

export async function planReframe(
  videoPath: string,
  opts: { model?: string; every?: number; deadbandPx?: number } = {}
): Promise<{ detection: DetectionResult; segments: CropSegment[]; credit: string }> {
  const detection = await detectFaces(videoPath, opts);
  const segments = planCrops(detection, detection.samples, opts);
  return { detection, segments, credit: YUNET_CREDIT };
}

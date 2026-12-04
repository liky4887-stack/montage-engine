// Viral segment scouting (owner request 2026-12-04: "cut each video into the
// most viral segments, chosen by whatever method works best - for example the
// comments and the top-trending parts"). ANALYSIS ONLY: this tool reads a
// video's timeline signals and RANKS candidate segments. It never downloads,
// cuts, uploads or posts; the cut still goes through the approved edit-plan
// flow and the gates in montage-studio YOUTUBE-FLOW.md.
//
// Three independent signals, combined into one heat timeline:
//  1. comments: audience timestamp references ("12:34", "the part at 3:21")
//     from a comments FILE the owner supplies (JSON array or plain text).
//     The system does not fetch comments itself: no API key exists, and
//     scraping YouTube pages breaks its Terms of Service.
//  2. loudness jumps from momentScout (shouting, laughter, sudden emphasis).
//  3. transcript pacing from ASR/aligned words: dense, fast passages and
//     question/exclamation punctuation tend to be the quotable moments.
//
// Every signal is normalised to 0..1 before weighting, so a video with no
// comments still ranks by analysis alone and vice versa.

export type Word = { t0: number; t1: number; word: string };
export type StaticSpan = { t0: number; t1: number };
export type LoudPoint = { t: number; jumpDb: number };
export type CommentRef = { t: number; likes: number; text: string };

export type SegmentScore = {
  comments: number; // 0..1
  loudness: number; // 0..1
  pacing: number; // 0..1
  total: number; // weighted combination
};

export type Segment = {
  start: number;
  end: number;
  score: SegmentScore;
  reasons: string[]; // human-readable, shown in the report before any cut
};

// ---- comments parsing -------------------------------------------------

// "1:23" / "12:34" / "1:02:34" -> seconds. Returns null when not a timestamp.
export function parseTimestampToken(tok: string): number | null {
  const m = tok.match(/^(\d{1,2}):([0-5]\d)(?::([0-5]\d))?$/);
  if (!m) return null;
  if (m[3] !== undefined) return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  return Number(m[1]) * 60 + Number(m[2]);
}

// Accepts:
//  - JSON array: [{"t": 83, "likes": 12, "text": "..."}] or
//    {"timestamp": "1:23", ...}; unknown fields are ignored.
//  - plain text: one comment per line; the FIRST timestamp token is the
//    moment referenced, a trailing "N likes" is the like count (default 0).
export function parseCommentsFile(text: string): CommentRef[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('[')) {
    const arr = JSON.parse(trimmed) as unknown[];
    const out: CommentRef[] = [];
    for (const raw of arr) {
      if (typeof raw !== 'object' || raw === null) continue;
      const o = raw as Record<string, unknown>;
      let t: number | null = null;
      if (typeof o.t === 'number') t = o.t;
      else if (typeof o.time === 'number') t = o.time;
      else if (typeof o.timestamp === 'string') t = parseTimestampToken(o.timestamp.trim());
      if (t === null) continue;
      out.push({
        t,
        likes: typeof o.likes === 'number' && o.likes > 0 ? Math.floor(o.likes) : 0,
        text: typeof o.text === 'string' ? o.text : '',
      });
    }
    return out;
  }
  const out: CommentRef[] = [];
  for (const line of trimmed.split('\n')) {
    const toks = line.split(/\s+/);
    let t: number | null = null;
    for (const tok of toks) {
      const clean = tok.replace(/[()[\]",.;!؟?]/g, '');
      const v = parseTimestampToken(clean);
      if (v !== null) {
        t = v;
        break;
      }
    }
    if (t === null) continue;
    const lm = line.match(/(\d+)\s+likes?\b/i);
    out.push({ t, likes: lm ? Number(lm[1]) : 0, text: line.trim() });
  }
  return out;
}

// ---- heat timeline -----------------------------------------------------

export type HeatBucket = { t: number; comments: number; loudness: number; pacing: number };

function normalize(vals: number[]): number[] {
  const max = Math.max(...vals, 0);
  if (max <= 0) return vals.map(() => 0);
  return vals.map((v) => v / max);
}

// One heat value per bucketSec of the video, per signal, each normalised.
export function buildHeat(
  durationSec: number,
  opts: { bucketSec?: number; comments?: CommentRef[]; loudMarkers?: LoudPoint[]; words?: Word[] } = {}
): HeatBucket[] {
  const bucketSec = opts.bucketSec ?? 5;
  const n = Math.max(1, Math.ceil(durationSec / bucketSec));
  const comments = new Array(n).fill(0);
  const loudness = new Array(n).fill(0);
  const pacing = new Array(n).fill(0);

  for (const c of opts.comments ?? []) {
    const i = Math.floor(c.t / bucketSec);
    if (i >= 0 && i < n) comments[i] += 1 + c.likes; // a bare mention still counts
  }
  for (const m of opts.loudMarkers ?? []) {
    const i = Math.floor(m.t / bucketSec);
    if (i >= 0 && i < n) loudness[i] += m.jumpDb;
  }
  for (const w of opts.words ?? []) {
    const i = Math.floor(w.t0 / bucketSec);
    if (i >= 0 && i < n) {
      pacing[i] += 1;
      if (/[!?؟]$/.test(w.word)) pacing[i] += 2; // question/exclamation punch
    }
  }
  const cn = normalize(comments);
  const ln = normalize(loudness);
  const pn = normalize(pacing);
  return cn.map((_, i) => ({ t: i * bucketSec, comments: cn[i], loudness: ln[i], pacing: pn[i] }));
}

// ---- segment picking ---------------------------------------------------

// Snap t to the nearest inter-word gap >= minGapSec, searching at most
// maxShiftSec in direction dir (-1 earlier, +1 later). Falls back to t.
export function snapToGap(words: Word[], t: number, dir: -1 | 1, maxShiftSec = 3, minGapSec = 0.25): number {
  const sorted = [...words].sort((a, b) => a.t0 - b.t0);
  let best = t;
  let bestShift = Infinity;
  for (let i = 0; i < sorted.length - 1; i++) {
    const gapStart = sorted[i].t1;
    const gapLen = sorted[i + 1].t0 - sorted[i].t1;
    if (gapLen < minGapSec) continue;
    const shift = (gapStart - t) * dir;
    if (shift >= 0 && shift <= maxShiftSec && shift < bestShift) {
      best = gapStart;
      bestShift = shift;
    }
  }
  return best;
}

function overlaps(a0: number, a1: number, b0: number, b1: number): boolean {
  return a0 < b1 && b0 < a1;
}

// Rank candidate segments. Peaks are heat-bucket maxima above
// peakThreshold (of the top combined heat); each peak grows to a target
// length centred on it, snaps to speech gaps, and loses any static span.
export function pickSegments(
  durationSec: number,
  opts: {
    bucketSec?: number;
    comments?: CommentRef[];
    loudMarkers?: LoudPoint[];
    words?: Word[];
    staticSpans?: StaticSpan[];
    targetLenSec?: number;
    minLenSec?: number;
    maxSegments?: number;
    peakThreshold?: number; // fraction of the max combined heat, default 0.4
    weights?: { comments: number; loudness: number; pacing: number };
  } = {}
): Segment[] {
  const {
    targetLenSec = 30,
    minLenSec = 8,
    maxSegments = 5,
    peakThreshold = 0.4,
    weights = { comments: 3, loudness: 2, pacing: 1 },
  } = opts;
  const words = opts.words ?? [];
  const heat = buildHeat(durationSec, opts);
  const combined = heat.map((b) => b.comments * weights.comments + b.loudness * weights.loudness + b.pacing * weights.pacing);
  const maxHeat = Math.max(...combined, 0);
  if (maxHeat <= 0) return [];

  // Peak buckets: local maxima at or above the threshold.
  const peaks: number[] = [];
  for (let i = 0; i < combined.length; i++) {
    if (combined[i] < maxHeat * peakThreshold) continue;
    const left = i > 0 ? combined[i - 1] : -1;
    const right = i < combined.length - 1 ? combined[i + 1] : -1;
    if (combined[i] >= left && combined[i] >= right) peaks.push(i);
  }
  peaks.sort((a, b) => combined[b] - combined[a]);

  const segments: Segment[] = [];
  for (const pi of peaks) {
    if (segments.length >= maxSegments) break;
    const bucketSec = opts.bucketSec ?? 5;
    const centre = heat[pi].t + bucketSec / 2;
    let start = Math.max(0, centre - targetLenSec / 2);
    let end = Math.min(durationSec, start + targetLenSec);
    start = Math.max(0, end - targetLenSec);
    if (words.length) {
      start = snapToGap(words, start, -1);
      end = snapToGap(words, end, 1);
    }
    // Cut away static spans that overlap the edges; drop if a static span
    // eats the middle third (the "moment" is a frozen frame).
    for (const s of opts.staticSpans ?? []) {
      if (overlaps(start, end, s.t0, s.t1)) {
        if (s.t0 <= start + (end - start) / 3 && s.t1 >= end - (end - start) / 3) {
          start = end; // poisoned: mark for drop
          break;
        }
        if (s.t0 <= start) start = Math.max(start, s.t1);
        if (s.t1 >= end) end = Math.min(end, s.t0);
      }
    }
    if (end - start < minLenSec) continue;
    if (segments.some((sg) => overlaps(start, end, sg.start, sg.end))) continue;

    const i0 = Math.floor(start / (opts.bucketSec ?? 5));
    const i1 = Math.min(heat.length - 1, Math.floor(end / (opts.bucketSec ?? 5)));
    let c = 0, l = 0, p = 0, cnt = 0;
    for (let i = i0; i <= i1; i++) {
      c += heat[i].comments;
      l += heat[i].loudness;
      p += heat[i].pacing;
      cnt++;
    }
    c /= cnt;
    l /= cnt;
    p /= cnt;
    const reasons: string[] = [];
    if (c > 0) reasons.push('audience comments point at this moment');
    if (l > 0) reasons.push('loudness jump (shout/laugh/emphasis)');
    if (p > 0) reasons.push('dense, punchy speech');
    segments.push({
      start,
      end,
      score: {
        comments: c,
        loudness: l,
        pacing: p,
        total: c * weights.comments + l * weights.loudness + p * weights.pacing,
      },
      reasons,
    });
  }
  return segments.sort((a, b) => b.score.total - a.score.total);
}

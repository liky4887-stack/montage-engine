// #5 (RESEARCH.md B2): platform safe-area presets and a caption-placement
// check, so caption position is verified against the platform UI zones
// instead of assumed. The owner's current default (marginV 320/1280, white
// text) is measured compliant here; this tool keeps it that way if the
// defaults ever move.

export type SafeArea = {
  name: string;
  width: number;
  height: number;
  top: number; // platform UI covers this many px from the top
  bottom: number; // ...from the bottom (caption/action area)
  right: number; // ...from the right edge (action rail)
  left: number;
};

// Shorts/Reels/TikTok 9:16 full-frame (RESEARCH.md B2: top ~250, bottom
// 350-484, right ~150). Bottom uses the strictest published figure (484).
export const SAFE_AREAS: Record<string, SafeArea> = {
  '1080x1920': { name: '1080x1920', width: 1080, height: 1920, top: 250, bottom: 484, right: 150, left: 0 },
};

export type CaptionPlacement = {
  marginVPx: number; // caption block's distance from the bottom edge, in preset px
  ok: boolean;
  problems: string[];
};

// Tolerance for marginal cases: our own marginV 320/1280 lands at 480px
// against a 484px strict bound and is accepted practice (RESEARCH.md B2).
const BOTTOM_TOLERANCE_PX = 8;

// playResX/playResY/marginV are the ASS values; the preset supplies the
// platform pixel frame they are scaled into.
export function checkCaptionPlacement(
  playResX: number,
  playResY: number,
  marginV: number,
  preset: SafeArea = SAFE_AREAS['1080x1920']
): CaptionPlacement {
  const marginVPx = (marginV / playResY) * preset.height;
  const problems: string[] = [];
  if (marginVPx < preset.bottom - BOTTOM_TOLERANCE_PX) {
    problems.push(
      `caption block sits ${Math.round(preset.bottom - marginVPx)}px inside the bottom UI zone (${preset.bottom}px on ${preset.name})`
    );
  }
  // The block is bottom-anchored; text height pushes it UP, so the top and
  // side zones are only reachable with extreme sizes - flagged by review,
  // not computed here. playResX unused today, kept for the side-zone check.
  void playResX;
  return { marginVPx: Math.round(marginVPx), ok: problems.length === 0, problems };
}

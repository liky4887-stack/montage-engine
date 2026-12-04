// E3/#6 (RESEARCH-DEEP.md, RESEARCH.md A6): sound bridges. A J-cut starts
// the next clip's audio a few frames BEFORE its picture; an L-cut keeps a
// clip's audio running UNDER the next picture. Cutting picture and audio on
// the same frame is what makes jump cuts jarring (S10).
//
// Off by default: every clip's audioLeadMs/audioTrailMs defaults to 0 and
// this path only runs when a plan sets one of them (validateEditPlan bounds
// them to the neighbouring material and hard cuts).
//
// One ffmpeg filter_complex: video is trimmed and concatenated at the cut
// points; each clip's audio is trimmed WIDER by its lead/trail, placed on
// the output timeline with adelay, and mixed (normalize=0 so levels don't
// drop) before a final atrim to the exact video duration.

export type BridgeClip = { in: number; out: number; audioLeadMs: number; audioTrailMs: number };

const t3 = (n: number) => n.toFixed(3);

export function buildSoundBridgeCutFilter(clips: BridgeClip[]): { filterComplex: string; videoDurationSec: number } {
  const vParts: string[] = [];
  const aParts: string[] = [];
  const vLabels: string[] = [];
  const aLabels: string[] = [];
  let pictureStart = 0;
  clips.forEach((c, i) => {
    const dur = c.out - c.in;
    vParts.push(`[0:v]trim=start=${t3(c.in)}:end=${t3(c.out)},setpts=PTS-STARTPTS[v${i}]`);
    vLabels.push(`[v${i}]`);
    const aIn = c.in - c.audioLeadMs / 1000;
    const aOut = c.out + c.audioTrailMs / 1000;
    const delayMs = Math.max(0, Math.round((pictureStart - c.audioLeadMs / 1000) * 1000));
    aParts.push(`[0:a]atrim=start=${t3(aIn)}:end=${t3(aOut)},asetpts=PTS-STARTPTS,adelay=${delayMs}:all=1[a${i}]`);
    aLabels.push(`[a${i}]`);
    pictureStart += dur;
  });
  const videoDurationSec = pictureStart;
  const filterComplex = [
    ...vParts,
    ...aParts,
    `${vLabels.join('')}concat=n=${clips.length}:v=1:a=0[v]`,
    `${aLabels.join('')}amix=inputs=${clips.length}:duration=longest:normalize=0,atrim=0:${t3(videoDurationSec)},asetpts=PTS-STARTPTS[a]`,
  ].join(';');
  return { filterComplex, videoDurationSec };
}

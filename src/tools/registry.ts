import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

// Vendored tool layer: kajisho5/ffmpeg-skill (MIT), see tools/ffmpeg-skill/VENDORED.md.
// The engine runs these Python tools as subprocesses with argv arrays — never shell strings.

const here = path.dirname(fileURLToPath(import.meta.url));
export const TOOL_SCRIPTS_DIR = path.resolve(here, '../../tools/ffmpeg-skill/scripts');

export type ToolName = 'cut' | 'fit' | 'silence' | 'loudness' | 'caption' | 'probe' | 'join' | 'ffmpeg';

export type ToolSpec = {
  name: ToolName;
  script: string; // file name inside TOOL_SCRIPTS_DIR
  description: string;
};

export const TOOLS: Record<ToolName, ToolSpec> = {
  cut: {
    name: 'cut',
    script: 'cut.py',
    description: 'Trim and join segments of one source, frame-accurate on request',
  },
  fit: {
    name: 'fit',
    script: 'fit.py',
    description: 'Reframe to an aspect ratio (9:16, 1:1, 16:9) by crop, pad or blur',
  },
  silence: {
    name: 'silence',
    script: 'silence.py',
    description: 'Remove pauses and filler words, keeping speech tight',
  },
  loudness: {
    name: 'loudness',
    script: 'loudness.py',
    description: 'Measure and normalise loudness to a LUFS target',
  },
  caption: {
    name: 'caption',
    script: 'caption.py',
    description: 'Burn in captions from SRT, with pop/slide animation and karaoke highlight',
  },
  probe: {
    name: 'probe',
    script: 'probe.py',
    description: 'Inspect media files (duration, streams, keyframes) as JSON',
  },
  join: {
    name: 'join',
    script: 'join.py',
    description: 'Join clips with xfade transitions (fade, dissolve, fadewhite, ...)',
  },
  ffmpeg: {
    name: 'ffmpeg',
    script: 'ffmpeg', // raw ffmpeg binary, not a Python script
    description: 'Direct ffmpeg pass for engine-built filter graphs (zoom, tick SFX)',
  },
};

export type ToolCommand = {
  tool: ToolName;
  script: string; // absolute path to the Python script
  args: string[]; // argv after the script name; passed to execFile, never a shell
};

export function toolCommand(name: ToolName, args: string[]): ToolCommand {
  if (name === 'ffmpeg') return { tool: name, script: 'ffmpeg', args };
  return { tool: name, script: path.join(TOOL_SCRIPTS_DIR, TOOLS[name].script), args };
}

export function vendoredToolsPresent(): { ok: boolean; missing: ToolName[] } {
  // 'ffmpeg' is the system binary, not a vendored script.
  const missing = (Object.keys(TOOLS) as ToolName[]).filter(
    (name) => name !== 'ffmpeg' && !fs.existsSync(path.join(TOOL_SCRIPTS_DIR, TOOLS[name].script))
  );
  return { ok: missing.length === 0, missing };
}

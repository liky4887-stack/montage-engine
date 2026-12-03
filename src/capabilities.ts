// Capability probe: reports what this device can actually execute. Features from
// Barty-Bart (motion B-roll, object separation) are capability-gated here, never
// claimed when their dependencies are missing.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { run, ffmpegAvailable } from './ffmpeg.js';

export type Runner = (cmd: string, args: string[], opts?: { timeoutMs?: number }) => Promise<{ code: number; stdout: string; stderr: string }>;

export type CapabilityReport = {
  ffmpeg: { available: boolean; version: string | null };
  python3: { available: boolean; version: string | null };
  vendoredTools: { dir: string; present: boolean; tools: string[] };
  whisper: { available: boolean; binary: string | null };
  fonts: { arabic: string[] };
  renderer: 'ffmpeg' | 'hyperframes';
  features: {
    broll: { available: boolean; mode: 'overlay' | 'unavailable'; note: string };
    objectSeparation: { available: boolean; mode: 'auto' | 'manual' | 'unavailable'; note: string };
    hyperframes: { available: boolean; version: string | null; note: string };
  };
};

async function binaryVersion(runner: Runner, cmd: string, args: string[]): Promise<string | null> {
  const r = await runner(cmd, args, { timeoutMs: 10_000 });
  if (r.code !== 0) return null;
  const line = (r.stdout || r.stderr).split('\n')[0]?.trim();
  return line || 'unknown';
}

export async function probeCapabilities(
  deps: { runner?: Runner; toolsDir?: string; ffmpegVersion?: () => Promise<string | null> } = {}
): Promise<CapabilityReport> {
  const runner = deps.runner ?? run;
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const toolsDir = deps.toolsDir ?? path.join(repoRoot, 'tools', 'ffmpeg-skill', 'scripts');
  const ffVer = deps.ffmpegVersion ? await deps.ffmpegVersion() : await ffmpegAvailable();

  let tools: string[] = [];
  let present = false;
  try {
    tools = fs.readdirSync(toolsDir).filter((f) => f.endsWith('.py'));
    present = tools.length > 0;
  } catch {
    present = false;
  }

  const pyVer = await binaryVersion(runner, 'python3', ['--version']);
  let whisperBinary: string | null = null;
  for (const name of ['whisper-cli', 'main', 'whisper']) {
    const r = await runner('which', [name], { timeoutMs: 5_000 });
    if (r.code === 0 && r.stdout.trim()) {
      whisperBinary = name;
      break;
    }
  }

  // rembg = subject/object separation via python; checked, never assumed.
  let rembg = false;
  if (pyVer) {
    const r = await runner('python3', ['-c', 'import rembg'], { timeoutMs: 15_000 });
    rembg = r.code === 0;
  }

  const hfVer = await binaryVersion(runner, 'hyperframes', ['--version']);

  // Arabic fonts installed on the device (multi-font Arabic captions need them).
  let arabicFonts: string[] = [];
  const fc = await runner('fc-list', [':lang=ar', 'family'], { timeoutMs: 10_000 });
  if (fc.code === 0 && fc.stdout.trim()) {
    arabicFonts = [...new Set(fc.stdout.split('\n').map((l) => l.split(',')[0].trim()).filter(Boolean))].sort();
  }

  return {
    ffmpeg: { available: ffVer !== null, version: ffVer },
    python3: { available: pyVer !== null, version: pyVer },
    vendoredTools: { dir: toolsDir, present, tools },
    whisper: { available: whisperBinary !== null, binary: whisperBinary },
    fonts: { arabic: arabicFonts },
    renderer: 'ffmpeg', // see docs/renderer-decision.md
    features: {
      broll: ffVer !== null && present
        ? { available: true, mode: 'overlay', note: 'B-roll as timed overlay clips via the vendored fit/overlay pipeline' }
        : { available: false, mode: 'unavailable', note: 'needs ffmpeg and the vendored tools' },
      objectSeparation: rembg
        ? { available: true, mode: 'auto', note: 'subject separation via rembg' }
        : { available: false, mode: pyVer ? 'manual' : 'unavailable',
            note: pyVer ? 'rembg not installed; subject separation falls back to manual masks' : 'needs python3' },
      hyperframes: hfVer
        ? { available: true, version: hfVer, note: 'optional renderer installed; ffmpeg stays the default until validated on this device' }
        : { available: false, version: null, note: 'not installed; optional, see docs/renderer-decision.md' },
    },
  };
}

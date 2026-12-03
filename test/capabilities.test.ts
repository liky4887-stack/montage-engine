import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { probeCapabilities } from '../src/capabilities.js';

const fakeRunner = (answers: Record<string, { code: number; stdout: string }>) =>
  async (cmd: string, args: string[]) => {
    const key = [cmd, ...args].join(' ');
    for (const [k, v] of Object.entries(answers)) {
      if (key.startsWith(k)) return { code: v.code, stdout: v.stdout, stderr: '' };
    }
    return { code: 1, stdout: '', stderr: 'not found' };
  };

describe('capability probe', () => {
  it('reports real probe results with all gates', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-tools-'));
    fs.writeFileSync(path.join(dir, 'cut.py'), '# stub');
    const report = await probeCapabilities({
      toolsDir: dir,
      ffmpegVersion: async () => '6.1.1',
      runner: fakeRunner({
        'python3 --version': { code: 0, stdout: 'Python 3.11.9' },
        'which whisper-cli': { code: 0, stdout: '/usr/bin/whisper-cli' },
        'python3 -c import rembg': { code: 1, stdout: '' },
        'hyperframes --version': { code: 1, stdout: '' },
      }),
    });
    expect(report.ffmpeg).toEqual({ available: true, version: '6.1.1' });
    expect(report.python3.available).toBe(true);
    expect(report.vendoredTools.present).toBe(true);
    expect(report.vendoredTools.tools).toContain('cut.py');
    expect(report.whisper).toEqual({ available: true, binary: 'whisper-cli' });
    expect(report.features.broll.available).toBe(true);
    expect(report.features.objectSeparation.mode).toBe('manual');
    expect(report.features.hyperframes.available).toBe(false);
    expect(report.renderer).toBe('ffmpeg');
  });

  it('never claims features whose dependencies are missing', async () => {
    const report = await probeCapabilities({
      toolsDir: path.join(os.tmpdir(), 'cf-tools-missing-' + Date.now()),
      ffmpegVersion: async () => null,
      runner: async () => ({ code: 1, stdout: '', stderr: '' }),
    });
    expect(report.ffmpeg.available).toBe(false);
    expect(report.features.broll.available).toBe(false);
    expect(report.features.objectSeparation.mode).toBe('unavailable');
    expect(report.whisper.available).toBe(false);
    expect(report.vendoredTools.present).toBe(false);
  });
});

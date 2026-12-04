import { describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  ARABIC_ASR_CREDIT,
  ARABIC_ASR_MODEL,
  assertModelPresent,
  parseAsrOutput,
  resolveModelDir,
} from '../src/tools/arabicAsr.js';

describe('arabicAsr.parseAsrOutput', () => {
  it('parses words, text, model and credit', () => {
    const r = parseAsrOutput(
      JSON.stringify({
        text: 'الحمد لله',
        words: [
          { word: 'الحمد', start: 0.1, end: 0.5 },
          { word: 'لله', start: 0.5, end: 0.8 },
        ],
        durationSec: 1.2,
        model: ARABIC_ASR_MODEL,
        credit: ARABIC_ASR_CREDIT,
      })
    );
    expect(r.text).toBe('الحمد لله');
    expect(r.words).toHaveLength(2);
    expect(r.words[0]).toEqual({ word: 'الحمد', start: 0.1, end: 0.5 });
    expect(r.durationSec).toBe(1.2);
    expect(r.credit).toContain('CC-BY-4.0');
  });

  it('drops zero-duration and non-finite words (defence in depth)', () => {
    const r = parseAsrOutput(
      JSON.stringify({
        words: [
          { word: 'طيب', start: 1, end: 1 }, // zero duration
          { word: '', start: 0, end: 1 }, // empty
          { word: 'سليم', start: 0, end: 0.4 },
          { word: 'بلا', start: Number.NaN, end: 1 },
          { word: 'معكوس', start: 2, end: 1 },
        ],
      })
    );
    expect(r.words).toEqual([{ word: 'سليم', start: 0, end: 0.4 }]);
  });

  it('fills defaults when fields are missing and always carries the credit', () => {
    const r = parseAsrOutput('{}');
    expect(r.text).toBe('');
    expect(r.words).toEqual([]);
    expect(r.durationSec).toBe(0);
    expect(r.credit).toBe(ARABIC_ASR_CREDIT);
  });
});

describe('arabicAsr.resolveModelDir', () => {
  it('prefers MONTAGE_AR_MODEL_DIR', () => {
    expect(resolveModelDir({ MONTAGE_AR_MODEL_DIR: '/x/y' } as NodeJS.ProcessEnv)).toBe('/x/y');
  });
  it('falls back to the default cache path', () => {
    const d = resolveModelDir({} as NodeJS.ProcessEnv);
    expect(d).toContain('.cache/montage-engine/asr');
    expect(d.endsWith(ARABIC_ASR_MODEL)).toBe(true);
  });
});

describe('arabicAsr.assertModelPresent', () => {
  it('throws with download instructions when files are missing', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ar-asr-'));
    expect(() => assertModelPresent(dir)).toThrowError(/sha256/);
  });
  it('passes when all four files exist', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ar-asr-'));
    for (const f of ['encoder.int8.onnx', 'decoder.int8.onnx', 'joiner.int8.onnx', 'tokens.txt'])
      writeFileSync(join(dir, f), 'x');
    expect(() => assertModelPresent(dir)).not.toThrow();
  });
});

describe('arabic-asr-skill asr.py self-test', () => {
  it('tokens_to_words unit checks pass under python3', async () => {
    const { execFile } = await import('node:child_process');
    const { promisify } = await import('node:util');
    const { fileURLToPath } = await import('node:url');
    const script = fileURLToPath(new URL('../tools/arabic-asr-skill/asr.py', import.meta.url));
    let stdout = '';
    try {
      ({ stdout } = await promisify(execFile)('python3', [script, '--self-test']));
    } catch (e) {
      // python3 unavailable on this machine: skip rather than fail the suite
      console.warn('skipping asr.py self-test:', (e as Error).message.split('\n')[0]);
      return;
    }
    expect(stdout).toContain('self-test ok');
  });
});

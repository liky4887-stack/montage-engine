import { describe, expect, it } from 'vitest';
import { parseAlignOutput } from '../src/tools/align.js';

describe('stable-ts alignment tool output parsing', () => {
  it('parses words and warnings, keeping script-estimated flags', () => {
    const out = parseAlignOutput(JSON.stringify({
      words: [
        { word: 'لما', start: 5.5, end: 5.6 },
        { word: 'تبدأ', start: 5.6, end: 5.6, estimated: true },
      ],
      warnings: ['Failed to align the last 3/11 words after 00:07.560.'],
    }));
    expect(out.words).toEqual([
      { word: 'لما', start: 5.5, end: 5.6 },
      { word: 'تبدأ', start: 5.6, end: 5.6, estimated: true },
    ]);
    expect(out.warnings).toHaveLength(1);
  });

  it('marks zero-duration words estimated even without the script flag', () => {
    const out = parseAlignOutput(JSON.stringify({
      words: [{ word: 'x', start: 2.0, end: 2.0 }],
    }));
    expect(out.words[0].estimated).toBe(true);
    expect(out.warnings).toEqual([]);
  });

  it('tolerates empty output', () => {
    expect(parseAlignOutput('{}')).toEqual({ words: [], warnings: [] });
  });
});

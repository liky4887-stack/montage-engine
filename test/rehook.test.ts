import { describe, expect, it } from 'vitest';
import { rehookReport } from '../src/tools/rehook.js';

describe('rehookReport (E4)', () => {
  it('needs no rehook windows for a short clip', () => {
    const r = rehookReport(14.4, []);
    expect(r.windows).toEqual([]);
    expect(r.ok).toBe(true);
  });

  it('opens a window 2-4 minutes after the hook and flags it when no beat lands', () => {
    const r = rehookReport(600, []);
    expect(r.windows).toHaveLength(1);
    expect(r.windows[0]).toMatchObject({ dueAfterSec: 120, dueBySec: 240 });
    expect(r.ok).toBe(false);
    expect(r.uncovered).toHaveLength(1);
  });

  it('a beat inside the window covers it and starts the next window', () => {
    const r = rehookReport(600, [150, 400]);
    expect(r.windows[0].coveredBySec).toBe(150);
    expect(r.windows[1]).toMatchObject({ dueAfterSec: 270, dueBySec: 390, coveredBySec: undefined }); // 400 lands 10s late
    expect(r.windows[2]).toMatchObject({ dueAfterSec: 520, dueBySec: 600, coveredBySec: undefined });
    expect(r.ok).toBe(false);
  });

  it('never places a window inside the opening 10s', () => {
    const r = rehookReport(600, [], { minIntervalSec: 5, maxIntervalSec: 60 });
    expect(r.windows[0].dueAfterSec).toBe(10);
  });
});

import { describe, expect, it } from 'vitest';
import { INTENT_TABLE, resolveIntents, rowTokens } from '../intents';

describe("Microsoft's app intent conflict table", () => {
  it('has all 21 rows', () => {
    expect(INTENT_TABLE.map((r) => r.row)).toEqual(Array.from({ length: 21 }, (_, i) => i + 1));
  });

  for (const row of INTENT_TABLE) {
    const describeSide = (side: (typeof row)['a']): string => `${side.channel} ${side.intent}`;
    it(`row ${row.row}: ${describeSide(row.a)} + ${describeSide(row.b)} → ${row.result}`, () => {
      const resolution = resolveIntents(rowTokens(row));
      expect(resolution.resolved).toBe(row.result);
      // Every documented combination must be recognised as documented.
      expect(resolution.row).not.toBeNull();
    });
  }

  it('gives the same answer whichever group is listed first', () => {
    for (const row of INTENT_TABLE) {
      const tokens = rowTokens(row);
      expect(resolveIntents([...tokens].reverse()).resolved).toBe(resolveIntents(tokens).resolved);
    }
  });
});

describe('intent resolution beyond the table', () => {
  it('reports no conflict for a single intent', () => {
    const one = resolveIntents([{ channel: 'user', intent: 'available' }]);
    expect(one).toMatchObject({ resolved: 'available', conflict: false, row: null, winners: ['available'] });
  });

  it('does not call the same intent on both channels a conflict (row 4)', () => {
    const both = resolveIntents([
      { channel: 'user', intent: 'required' },
      { channel: 'device', intent: 'required' },
    ]);
    expect(both).toMatchObject({ resolved: 'required', conflict: false, row: 4 });
  });

  it('only passes the winning intent on to filters', () => {
    const res = resolveIntents([
      { channel: 'device', intent: 'required' },
      { channel: 'device', intent: 'uninstall' },
    ]);
    expect(res.winners).toEqual(['required']);
  });

  it('keeps both intents for the merged Required and Available', () => {
    const res = resolveIntents([
      { channel: 'user', intent: 'required' },
      { channel: 'user', intent: 'available' },
    ]);
    expect(res.winners).toEqual(['required', 'available']);
  });

  it('marks combinations that are not in the table', () => {
    // Device Available + User Uninstall is not a documented pair.
    const pair = resolveIntents([
      { channel: 'device', intent: 'available' },
      { channel: 'user', intent: 'uninstall' },
    ]);
    expect(pair).toMatchObject({ resolved: 'uninstall', conflict: true, row: null });

    // Three different intents across both channels.
    const triple = resolveIntents([
      { channel: 'device', intent: 'required' },
      { channel: 'user', intent: 'available' },
      { channel: 'device', intent: 'uninstall' },
    ]);
    expect(triple).toMatchObject({ resolved: 'requiredAndAvailable', conflict: true, row: null });
  });

  it('lets a user uninstall override the row 7 exception', () => {
    const res = resolveIntents([
      { channel: 'user', intent: 'available' },
      { channel: 'device', intent: 'uninstall' },
      { channel: 'user', intent: 'uninstall' },
    ]);
    expect(res.resolved).toBe('uninstall');
  });

  it('adds the Company Portal note for row 7', () => {
    const res = resolveIntents([
      { channel: 'user', intent: 'available' },
      { channel: 'device', intent: 'uninstall' },
    ]);
    expect(res.row).toBe(7);
    expect(res.note).toMatch(/Company Portal/);
  });
});

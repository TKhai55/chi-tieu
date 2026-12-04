import { describe, expect, it } from 'vitest';
import { ValidationError } from './errors';
import { addGoal, addToGoal, goalProgress, paydaysUntil, setGoalDone } from './goals';
import { addSource } from './sources';
import { createDefaultData } from './storage';
import type { AppData } from './types';

function setup(): AppData {
  return addSource(createDefaultData(), { name: 'Tiết kiệm', kind: 'savings', openingBalance: 6_000_000 }, 'save');
}

describe('paydaysUntil', () => {
  it('counts expected paydays (salary day 10, early on weekends) before the deadline', () => {
    // 10/12 Thu, 8/1 Fri (10/1 is Sunday), 10/2? Tết → 3/2, 10/3, 10/4 Sat → 9/4, 8/5 Fri (10/5 Sun), 10/6
    expect(paydaysUntil(setup(), '2026-12-01', '2027-06-30')).toBe(7);
    expect(paydaysUntil(setup(), '2026-12-01', '2026-12-09')).toBe(0);
  });
});

describe('goalProgress', () => {
  it('follows the linked account and spreads the rest over paydays left', () => {
    const data = addGoal(setup(), { name: 'Laptop', target: 30_000_000, deadline: '2027-06-30', sourceId: 'save', saved: 0 }, 'g1');
    expect(goalProgress(data, data.goals[0], '2026-12-01')).toEqual({
      current: 6_000_000,
      remaining: 24_000_000,
      ratio: 0.2,
      paydaysLeft: 7,
      perPayday: 3_429_000,
    });
  });

  it('uses the hand-kept amount without an account, and has no per-payday without a deadline', () => {
    let data = addGoal(setup(), { name: 'Quỹ du lịch', target: 10_000_000, saved: 2_000_000 }, 'g1');
    data = addToGoal(data, 'g1', 500_000);
    expect(goalProgress(data, data.goals[0], '2026-12-01')).toMatchObject({ current: 2_500_000, perPayday: null });
  });

  it('validates and can be marked done', () => {
    expect(() => addGoal(setup(), { name: '', target: 1, saved: 0 })).toThrow(ValidationError);
    expect(() => addGoal(setup(), { name: 'x', target: 0, saved: 0 })).toThrow(ValidationError);
    const data = setGoalDone(addGoal(setup(), { name: 'x', target: 1_000, saved: 0 }, 'g'), 'g', true);
    expect(data.goals[0].done).toBe(true);
  });
});

import { MAX_AMOUNT } from './amount';
import { realBalance } from './balances';
import { parseISODate } from './dates';
import { ValidationError } from './errors';
import { newId } from './id';
import { expectedPayday } from './payday';
import { periodOf, shiftKey } from './periods';
import type { AppData, SavingsGoal } from './types';

export type GoalInput = Omit<SavingsGoal, 'id' | 'done'>;

function validate(data: AppData, input: GoalInput): GoalInput {
  const name = input.name.trim();
  if (!name) throw new ValidationError('Tên mục tiêu không được để trống.');
  if (!Number.isInteger(input.target) || input.target <= 0 || input.target > MAX_AMOUNT) {
    throw new ValidationError('Số tiền mục tiêu không hợp lệ.');
  }
  if (input.deadline && !parseISODate(input.deadline)) throw new ValidationError('Hạn không hợp lệ.');
  if (input.sourceId && !data.sources.some((s) => s.id === input.sourceId && s.kind !== 'person')) {
    throw new ValidationError('Tài khoản không hợp lệ.');
  }
  if (!Number.isInteger(input.saved) || input.saved < 0) throw new ValidationError('Số đã có không hợp lệ.');
  return {
    name,
    target: input.target,
    ...(input.deadline ? { deadline: input.deadline } : {}),
    ...(input.sourceId ? { sourceId: input.sourceId } : {}),
    saved: input.sourceId ? 0 : input.saved,
  };
}

export function addGoal(data: AppData, input: GoalInput, id: string = newId()): AppData {
  return { ...data, goals: [...data.goals, { ...validate(data, input), id }] };
}

export function updateGoal(data: AppData, id: string, input: GoalInput): AppData {
  const valid = validate(data, input);
  return { ...data, goals: data.goals.map((g) => (g.id === id ? { id, ...valid, ...(g.done ? { done: true } : {}) } : g)) };
}

export function removeGoal(data: AppData, id: string): AppData {
  return { ...data, goals: data.goals.filter((g) => g.id !== id) };
}

export function setGoalDone(data: AppData, id: string, done: boolean): AppData {
  return { ...data, goals: data.goals.map((g) => (g.id === id ? { ...g, done } : g)) };
}

/** Adds to a goal without an account (money kept elsewhere, e.g. cash in a drawer). */
export function addToGoal(data: AppData, id: string, amount: number): AppData {
  if (!Number.isInteger(amount) || amount === 0) throw new ValidationError('Số tiền không hợp lệ.');
  return {
    ...data,
    goals: data.goals.map((g) => (g.id === id ? { ...g, saved: Math.max(g.saved + amount, 0) } : g)),
  };
}

export interface GoalProgress {
  current: number;
  remaining: number;
  /** 0–1. */
  ratio: number;
  /** Paydays left before the deadline (the next one included). */
  paydaysLeft: number | null;
  /** To set aside each payday to make it in time. */
  perPayday: number | null;
}

/** How many expected paydays fall between today (exclusive) and the deadline (inclusive). */
export function paydaysUntil(data: AppData, today: string, deadline: string): number {
  let key = periodOf(data.settings, today).key;
  let count = 0;
  for (let i = 0; i < 600; i++) {
    key = shiftKey(key, 1);
    const payday = expectedPayday(data, key).expected;
    if (payday > deadline) break;
    if (payday > today) count += 1;
  }
  return count;
}

export function goalProgress(data: AppData, goal: SavingsGoal, today: string): GoalProgress {
  const current = Math.max(goal.sourceId ? realBalance(data, goal.sourceId) : goal.saved, 0);
  const remaining = Math.max(goal.target - current, 0);
  const paydaysLeft = goal.deadline ? paydaysUntil(data, today, goal.deadline) : null;
  return {
    current,
    remaining,
    ratio: Math.min(current / goal.target, 1),
    paydaysLeft,
    perPayday:
      paydaysLeft === null || remaining === 0
        ? null
        : Math.ceil(remaining / Math.max(paydaysLeft, 1) / 1000) * 1000,
  };
}

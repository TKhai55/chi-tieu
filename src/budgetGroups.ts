import { parentCategoryId } from './categories';
import type { AppData, BudgetGroup } from './types';

export type { BudgetGroup };

export const BUDGET_GROUP_LABELS: Record<BudgetGroup, string> = {
  flexible: 'Linh hoạt',
  fixed: 'Cố định',
  off_budget: 'Ngoài budget',
};

const PARENT_DEFAULTS: Record<string, BudgetGroup> = {
  bills: 'fixed',
  housing: 'fixed',
  insurance: 'fixed',
  education: 'fixed',
  travel: 'off_budget',
};

/** Subcategories whose nature differs from their parent's. */
const SUBCATEGORY_DEFAULTS: Record<string, BudgetGroup> = {
  'housing.repair': 'flexible',
  'housing.household': 'flexible',
  'education.books': 'flexible',
};

/** Group before any user choice. */
export function defaultBudgetGroup(data: AppData, categoryId: string): BudgetGroup {
  return (
    SUBCATEGORY_DEFAULTS[categoryId] ??
    PARENT_DEFAULTS[parentCategoryId(data, categoryId)] ??
    'flexible'
  );
}

/**
 * flexible: day-to-day spending, counts toward the weekly allowance.
 * fixed: estimated once per period (rent, bills…).
 * off_budget: one-offs paid from a separate fund (trips).
 *
 * Precedence: the user's choice for the subcategory, then for its parent, then defaults.
 */
export function budgetGroupOf(data: AppData, categoryId: string): BudgetGroup {
  const overrides = data.budget.groupOverrides;
  const parentId = parentCategoryId(data, categoryId);
  return overrides[categoryId] ?? overrides[parentId] ?? defaultBudgetGroup(data, categoryId);
}

/** Sets (or with null, clears) the user's choice for a category or subcategory. */
export function setBudgetGroup(
  data: AppData,
  categoryId: string,
  group: BudgetGroup | null,
): AppData {
  const groupOverrides = { ...data.budget.groupOverrides };
  if (group === null) delete groupOverrides[categoryId];
  else groupOverrides[categoryId] = group;
  return { ...data, budget: { ...data.budget, groupOverrides } };
}

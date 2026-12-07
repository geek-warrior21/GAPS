/** Session 15: the premade catalog's own cap, counted inside the monthly AI budget. */
export const DEFAULT_CATALOG_BUDGET_INR = 1500;

export function readCatalogBudgetInr(env: Record<string, string | undefined>): number {
  const raw = Number(env.CATALOG_BUDGET_INR);
  return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_CATALOG_BUDGET_INR;
}

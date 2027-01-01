export const TemplateCategories = Object.freeze({
  SQL: "sql",
  PAYMENTS: "payments",
  PII: "pii",
  INJECTION: "injection",
  BUDGET: "budget",
  GENERAL: "general",
} as const);

export type TemplateCategory = (typeof TemplateCategories)[keyof typeof TemplateCategories];

export const TEMPLATE_CATEGORY_VALUES: readonly TemplateCategory[] = Object.freeze(
  Object.values(TemplateCategories),
);

export const TemplateParameterTypes = Object.freeze({
  NUMBER: "number",
  TEXT: "text",
  ROUTE: "route",
} as const);

export type TemplateParameterType =
  (typeof TemplateParameterTypes)[keyof typeof TemplateParameterTypes];

export const TEMPLATE_PARAMETER_TYPE_VALUES: readonly TemplateParameterType[] = Object.freeze(
  Object.values(TemplateParameterTypes),
);

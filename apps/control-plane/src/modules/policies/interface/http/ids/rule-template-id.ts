const PREFIX = "tpl_";

export const RULE_TEMPLATE_ID_PATTERN =
  /^tpl_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function toPublicRuleTemplateId(uuid: string): string {
  return `${PREFIX}${uuid}`;
}

/** Expects an id that the request schema has already checked against the pattern. */
export function toRuleTemplateUuid(publicId: string): string {
  return publicId.slice(PREFIX.length);
}

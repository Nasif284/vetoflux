import type { ToolDefinition, ToolVersion } from "../interfaces/tools.interfaces.ts";
import { type DefinitionPart, definitionParts, partLabel } from "./definition-parts.ts";

export interface PartChange {
  readonly field: string;
  readonly label: string;
  /** Null when that version does not have the part. */
  readonly before: DefinitionPart | null;
  readonly after: DefinitionPart | null;
}

export interface DefinitionChanges {
  readonly changed: readonly PartChange[];
  readonly unchanged: readonly DefinitionPart[];
  /** The API says that something changed, but no part on the page explains it. */
  readonly hasUnseenChange: boolean;
}

const DESCRIPTION_HASH_FIELDS: readonly string[] = ["title", "description"];

function isUnchanged(before: DefinitionPart | null, after: DefinitionPart | null): boolean {
  return (
    before !== null &&
    after !== null &&
    after.text !== null &&
    before.text === after.text &&
    before.format === after.format
  );
}

function compareParts(before: ToolDefinition, after: ToolDefinition) {
  const beforeParts = definitionParts(before);
  const afterParts = definitionParts(after);
  const fields = new Set([...afterParts, ...beforeParts].map(({ field }) => field));
  return [...fields].map((field): PartChange => ({
    field,
    label: partLabel(field),
    before: beforeParts.find((part) => part.field === field) ?? null,
    after: afterParts.find((part) => part.field === field) ?? null,
  }));
}

export function compareVersions(before: ToolVersion, after: ToolVersion): DefinitionChanges {
  const parts = compareParts(before.definition, after.definition);
  const changed = parts.filter((part) => !isUnchanged(part.before, part.after));
  const unchanged = parts
    .filter((part) => isUnchanged(part.before, part.after))
    .map(({ after: part }) => part)
    .filter((part) => part !== null);

  // Security: each hash that differs must be explained by a part it covers.
  const isInDescriptionHash = ({ field }: PartChange) => DESCRIPTION_HASH_FIELDS.includes(field);
  const isDescriptionExplained =
    before.descriptionHash === after.descriptionHash || changed.some(isInDescriptionHash);
  const isSchemaExplained =
    before.schemaHash === after.schemaHash ||
    changed.some((change) => !isInDescriptionHash(change));
  return {
    changed,
    unchanged,
    hasUnseenChange: changed.length === 0 || !isDescriptionExplained || !isSchemaExplained,
  };
}

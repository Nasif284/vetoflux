import type { ToolDefinition } from "../interfaces/tools.interfaces.ts";
import { printJson } from "./print-json.ts";
import type { TextFormat } from "./visible-text.ts";

export interface IDefinitionPart {
  /** The field name in the definition. */
  readonly field: string;
  readonly label: string;
  readonly format: TextFormat;
  /** Null when the part can't be printed. */
  readonly text: string | null;
}

const KNOWN_LABELS: ReadonlyMap<string, string> = new Map([
  ["title", "Title"],
  ["description", "Description"],
  ["inputSchema", "Input schema"],
  ["outputSchema", "Output schema"],
  ["annotations", "Annotations"],
]);

const TEXT_FIELDS: readonly string[] = ["title", "description"];
// The API hashes a null in these fields like a missing one.
const NULL_MEANS_MISSING: readonly string[] = [
  "title",
  "description",
  "outputSchema",
  "annotations",
];
/** `name` is the tool itself. `_meta` is not covered by an approval, so it is shown apart. */
const NOT_COVERED_FIELDS: readonly string[] = ["name", "_meta"];

export function partLabel(field: string): string {
  return KNOWN_LABELS.get(field) ?? field;
}

function toPart(definition: ToolDefinition, field: string): IDefinitionPart | null {
  const value = Object.hasOwn(definition, field) ? definition[field] : undefined;
  if (value === undefined || (value === null && NULL_MEANS_MISSING.includes(field))) {
    return null;
  }
  const label = partLabel(field);
  return TEXT_FIELDS.includes(field) && typeof value === "string"
    ? { field, label, format: "text", text: value }
    : { field, label, format: "json", text: printJson(value) };
}

/** Every field an approval covers. Security: an unknown field is shown too, under its own name. */
export function definitionParts(definition: ToolDefinition): IDefinitionPart[] {
  const otherFields = Object.keys(definition)
    .filter((field) => !KNOWN_LABELS.has(field) && !NOT_COVERED_FIELDS.includes(field))
    .sort();
  return [...KNOWN_LABELS.keys(), ...otherFields]
    .map((field) => toPart(definition, field))
    .filter((part) => part !== null);
}

/** True when both hold the same text in every part that an approval covers. */
export function isSameDefinition(left: ToolDefinition, right: ToolDefinition): boolean {
  const toText = (definition: ToolDefinition) =>
    JSON.stringify(
      definitionParts(definition).map(({ field, format, text }) => [field, format, text]),
    );
  return toText(left) === toText(right);
}

export function metaPart(definition: ToolDefinition): IDefinitionPart | null {
  return toPart(definition, "_meta");
}

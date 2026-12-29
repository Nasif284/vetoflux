import { ErrorRules, isDomainError } from "@vetoflux/errors";
import { ToolName } from "../../../../shared/domain/value-objects/tool-name.value-object.ts";
import { UpstreamsErrors } from "../errors/upstreams.errors.ts";

const MAX_NAME_LENGTH = 128;
const MAX_TITLE_LENGTH = 256;
const MAX_BYTES = 65_536;
const WHOLE_TOOL = "tools";
// The "u" flag reads a valid pair as one code point, so only unpaired surrogates match.
const LONE_SURROGATE = /\p{Surrogate}/u;

type JsonObject = Record<string, unknown>;

/** The plain JSON value behind the description hash. */
export interface IDescriptionPart {
  description: string | null;
  title: string | null;
}

// Security: every other field is hashed, so a field we do not know cannot change unseen.
const FIELDS_OUTSIDE_SCHEMA_PART: ReadonlySet<string> = new Set([
  "name",
  "title",
  "description",
  "_meta",
]);

/** The plain JSON value behind the schema hash: every field but name, title, description, _meta. */
export type SchemaPart = Readonly<Record<string, unknown>>;

function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isUnsafeText(text: string): boolean {
  return text.includes("\u0000") || LONE_SURROGATE.test(text);
}

// Security: a referenced document could change after the review, and a reader might fetch it.
function isRemoteReference(key: string, value: unknown): boolean {
  const isReference = key === "$ref" || key === "$dynamicRef";
  return isReference && typeof value === "string" && !value.startsWith("#");
}

function refuseUnsafeValue(key: string, value: unknown): unknown {
  // Security: JSON.stringify writes Infinity as null, so two definitions would get one hash.
  const isUnsafeNumber = typeof value === "number" && !Number.isFinite(value);
  // Postgres jsonb cannot store U+0000 or a lone surrogate.
  const isUnsafeString = isUnsafeText(key) || (typeof value === "string" && isUnsafeText(value));
  if (isUnsafeNumber || isUnsafeString || isRemoteReference(key, value)) {
    throw UpstreamsErrors.upstreamInvalidResponse(WHOLE_TOOL, ErrorRules.NOT_ALLOWED);
  }
  return value;
}

function serialise(raw: JsonObject): string {
  // Every value takes at least one byte and every character of a string another one.
  let leastBytes = 0;
  try {
    return JSON.stringify(raw, (key, value: unknown) => {
      leastBytes += 1 + (typeof value === "string" ? value.length : 0);
      // Security: stops early, so a huge tool costs no more than one at the limit.
      if (leastBytes > MAX_BYTES) {
        throw UpstreamsErrors.upstreamInvalidResponse(WHOLE_TOOL, ErrorRules.LENGTH);
      }
      return refuseUnsafeValue(key, value);
    });
  } catch (error) {
    // Nesting deep enough to overflow the stack is the upstream's fault, not an internal error.
    throw isDomainError(error)
      ? error
      : UpstreamsErrors.upstreamInvalidResponse(WHOLE_TOOL, ErrorRules.NOT_ALLOWED);
  }
}

function checkedName(raw: unknown): ToolName {
  if (typeof raw !== "string") {
    throw UpstreamsErrors.upstreamInvalidResponse("tools.name", ErrorRules.PATTERN);
  }
  if (raw.length < 1 || raw.length > MAX_NAME_LENGTH) {
    throw UpstreamsErrors.upstreamInvalidResponse("tools.name", ErrorRules.LENGTH);
  }
  try {
    return ToolName.create(raw);
  } catch {
    // ToolName blames the caller's request; here the upstream sent the name.
    throw UpstreamsErrors.upstreamInvalidResponse("tools.name", ErrorRules.PATTERN);
  }
}

function checkedText(raw: unknown, field: string): string | null {
  if (raw === undefined) {
    return null;
  }
  if (typeof raw !== "string") {
    throw UpstreamsErrors.upstreamInvalidResponse(field, ErrorRules.FORMAT);
  }
  return raw;
}

function checkedTitle(raw: unknown): string | null {
  const title = checkedText(raw, "tools.title");
  if (title !== null && title.length > MAX_TITLE_LENGTH) {
    throw UpstreamsErrors.upstreamInvalidResponse("tools.title", ErrorRules.LENGTH);
  }
  return title;
}

function checkInputSchema(raw: unknown): void {
  if (raw === undefined) {
    throw UpstreamsErrors.upstreamInvalidResponse("tools.inputSchema", ErrorRules.REQUIRED);
  }
  if (!isJsonObject(raw)) {
    throw UpstreamsErrors.upstreamInvalidResponse("tools.inputSchema", ErrorRules.FORMAT);
  }
}

/** One MCP tool as the upstream listed it. Every string in it is untrusted text. */
export class ToolDefinition {
  readonly name: ToolName;
  readonly title: string | null;
  readonly description: string | null;
  // Kept as text, so nobody can change the definition after it was checked.
  readonly #json: string;

  private constructor(
    json: string,
    name: ToolName,
    title: string | null,
    description: string | null,
  ) {
    this.#json = json;
    this.name = name;
    this.title = title;
    this.description = description;
  }

  static create(raw: unknown): ToolDefinition {
    if (!isJsonObject(raw)) {
      throw UpstreamsErrors.upstreamInvalidResponse(WHOLE_TOOL, ErrorRules.FORMAT);
    }
    const json = serialise(raw);
    if (new TextEncoder().encode(json).length > MAX_BYTES) {
      throw UpstreamsErrors.upstreamInvalidResponse(WHOLE_TOOL, ErrorRules.LENGTH);
    }
    checkInputSchema(raw["inputSchema"]);
    return new ToolDefinition(
      json,
      checkedName(raw["name"]),
      checkedTitle(raw["title"]),
      checkedText(raw["description"], "tools.description"),
    );
  }

  descriptionPart(): IDescriptionPart {
    return { description: this.description, title: this.title };
  }

  schemaPart(): SchemaPart {
    const hashed = Object.entries(this.toJSON()).filter(
      ([field]) => !FIELDS_OUTSIDE_SCHEMA_PART.has(field),
    );
    return { annotations: null, outputSchema: null, ...Object.fromEntries(hashed) };
  }

  toJSON(): JsonObject {
    return JSON.parse(this.#json) as JsonObject;
  }
}

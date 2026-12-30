import { canonicalJson, sha256 } from "@vetoflux/crypto";
import { schemaPartOf, type IDescriptionPart } from "@vetoflux/mcp-transport/tool-definition-parts";
import type {
  IListedTool,
  IToolFingerprinter,
} from "../../../application/ports/services/tool-fingerprinter.port.ts";
import type { IApprovedHashes } from "../../../domain/entities/upstream.entity.ts";

// The control plane's limits for a tool: outside them it was never approved.
const TOOL_NAME = /^[A-Za-z0-9_.\-/]{1,128}$/;
const MAX_TOOL_BYTES = 65_536;

type JsonObject = Readonly<Record<string, unknown>>;

export class Sha256ToolFingerprinter implements IToolFingerprinter {
  nameOf(raw: unknown): string | null {
    const name = isJsonObject(raw) ? raw["name"] : null;
    return typeof name === "string" && TOOL_NAME.test(name) ? name : null;
  }

  fingerprint(raw: unknown): IListedTool | null {
    const name = this.nameOf(raw);
    if (name === null || !isJsonObject(raw)) {
      return null;
    }
    const reviewedFields = Object.entries(raw).filter(([field]) => field !== "_meta");
    return { name, hashes: hashesOf(raw), definition: Object.fromEntries(reviewedFields) };
  }
}

function hashesOf(tool: JsonObject): IApprovedHashes | null {
  const description = descriptionPartOf(tool);
  if (description === null || !isJsonObject(tool["inputSchema"])) {
    return null;
  }
  try {
    if (Buffer.byteLength(JSON.stringify(tool)) > MAX_TOOL_BYTES) {
      return null;
    }
    return {
      descriptionHash: sha256(canonicalJson(description)),
      schemaHash: sha256(canonicalJson(schemaPartOf(tool))),
    };
  } catch {
    // Security: too deep to walk or not plain JSON, so it cannot be the approved definition.
    return null;
  }
}

function descriptionPartOf({ description, title }: JsonObject): IDescriptionPart | null {
  if (!isTextOrAbsent(description) || !isTextOrAbsent(title)) {
    return null;
  }
  return { description: description ?? null, title: title ?? null };
}

function isTextOrAbsent(value: unknown): value is string | undefined {
  return value === undefined || typeof value === "string";
}

function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

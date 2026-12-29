import type { FingerprintHashes } from "../../../domain/value-objects/fingerprint-hashes.value-object.ts";
import type { ToolDefinition } from "../../../domain/value-objects/tool-definition.value-object.ts";

export interface IToolFingerprinter {
  fingerprint(definition: ToolDefinition): FingerprintHashes;
}

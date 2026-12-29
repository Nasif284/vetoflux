import { createHash } from "node:crypto";
import type { IToolFingerprinter } from "../../../../src/modules/upstreams/application/ports/services/tool-fingerprinter.port.ts";
import { FingerprintHashes } from "../../../../src/modules/upstreams/domain/value-objects/fingerprint-hashes.value-object.ts";
import type { ToolDefinition } from "../../../../src/modules/upstreams/domain/value-objects/tool-definition.value-object.ts";

function hashOf(part: unknown): Uint8Array {
  return createHash("sha256").update(JSON.stringify(part)).digest();
}

// Unlike the real one it does not sort keys, so tests must list a tool's keys in one order.
export class FakeToolFingerprinter implements IToolFingerprinter {
  readonly #failures = new Map<string, Error>();

  failFor(toolName: string, error: Error): void {
    this.#failures.set(toolName, error);
  }

  fingerprint(definition: ToolDefinition): FingerprintHashes {
    const failure = this.#failures.get(definition.name.value);
    if (failure !== undefined) {
      throw failure;
    }
    return FingerprintHashes.create({
      description: hashOf(definition.descriptionPart()),
      schema: hashOf(definition.schemaPart()),
    });
  }
}

import { canonicalJson, sha256 } from "@vetoflux/crypto";
import { ErrorRules } from "@vetoflux/errors";
import type { IToolFingerprinter } from "../../../application/ports/services/tool-fingerprinter.port.ts";
import { UpstreamsErrors } from "../../../domain/errors/upstreams.errors.ts";
import { FingerprintHashes } from "../../../domain/value-objects/fingerprint-hashes.value-object.ts";
import type { ToolDefinition } from "../../../domain/value-objects/tool-definition.value-object.ts";

export class Sha256ToolFingerprinter implements IToolFingerprinter {
  fingerprint(definition: ToolDefinition): FingerprintHashes {
    return FingerprintHashes.create({
      description: hashOf(definition.descriptionPart()),
      schema: hashOf(definition.schemaPart()),
    });
  }
}

function hashOf(part: unknown): Uint8Array {
  let text: string;
  try {
    text = canonicalJson(part);
  } catch {
    // Nesting deep enough to overflow the stack is the upstream's fault, not an internal error.
    throw UpstreamsErrors.upstreamInvalidResponse("tools", ErrorRules.NOT_ALLOWED);
  }
  return sha256(text);
}

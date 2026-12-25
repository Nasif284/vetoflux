import type {
  BundleEncoder,
  EncodedBundle,
} from "../../../../src/modules/config-publish/application/ports/services/bundle-encoder.port.ts";
import { ConfigPublishErrors } from "../../../../src/modules/config-publish/domain/errors/config-publish.errors.ts";
import type { BundleContent } from "../../../../src/modules/config-publish/domain/value-objects/bundle-content.value-object.ts";
import { BundleHash } from "../../../../src/modules/config-publish/domain/value-objects/bundle-hash.value-object.ts";

export class FakeBundleEncoder implements BundleEncoder {
  readonly encoded: BundleContent[] = [];
  /** Zero keeps the short made-up bytes. */
  bundleBytes = 0;
  readonly #failing = new Set<string>();

  failFor(workspaceId: string): void {
    this.#failing.add(workspaceId);
  }

  encode(content: BundleContent): EncodedBundle {
    if (this.#failing.has(content.workspace.id.value)) {
      throw ConfigPublishErrors.bundleValueUnknown("status");
    }
    this.encoded.push(content);
    return {
      bytes:
        this.bundleBytes === 0
          ? new Uint8Array([this.encoded.length])
          : new Uint8Array(this.bundleBytes),
      hash: BundleHash.create(new Uint8Array(32).fill(this.encoded.length)),
    };
  }
}

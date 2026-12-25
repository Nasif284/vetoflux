import type { BundleContent } from "../../../domain/value-objects/bundle-content.value-object.ts";
import type { BundleHash } from "../../../domain/value-objects/bundle-hash.value-object.ts";

export interface EncodedBundle {
  bytes: Uint8Array;
  hash: BundleHash;
}

export interface BundleEncoder {
  /** Throws when a stored value has no counterpart in the bundle contract. */
  encode(content: BundleContent): EncodedBundle;
}

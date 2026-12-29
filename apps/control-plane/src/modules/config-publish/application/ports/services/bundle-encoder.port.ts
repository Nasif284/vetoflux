import type { IBundleContent } from "../../../domain/value-objects/bundle-content.value-object.ts";
import type { BundleHash } from "../../../domain/value-objects/bundle-hash.value-object.ts";

export interface IEncodedBundle {
  bytes: Uint8Array;
  hash: BundleHash;
}

export interface IBundleEncoder {
  /** Throws when a stored value has no counterpart in the bundle contract. */
  encode(content: IBundleContent): IEncodedBundle;
}

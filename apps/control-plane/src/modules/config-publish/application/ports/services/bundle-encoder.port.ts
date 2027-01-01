import type { IBundleContent } from "../../../domain/value-objects/bundle-content.value-object.ts";
import type { BundleHash } from "../../../domain/value-objects/bundle-hash.value-object.ts";

export interface IEncodedBundle {
  bytes: Uint8Array;
  hash: BundleHash;
}

export interface IBundleEncoder {
  /** Throws on a stored value the bundle contract does not have, and on an unusable active policy. */
  encode(content: IBundleContent): IEncodedBundle;
}

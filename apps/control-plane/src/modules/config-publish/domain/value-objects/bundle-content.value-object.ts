import type { CredentialState } from "../enums/credential-state.enum.ts";
import type {
  SealedCredential,
  SnapshotAgent,
  SnapshotKey,
  SnapshotUpstream,
  SnapshotWorkspace,
} from "./config-snapshot.value-object.ts";

export type BundleKey = Pick<SnapshotKey, "keyHash" | "mode" | "expiresAt">;

export interface BundleAgent extends SnapshotAgent {
  keys: readonly BundleKey[];
}

export interface BundleUpstream extends Omit<SnapshotUpstream, "credential" | "needsCredential"> {
  credentialState: CredentialState;
  /** Sealed for the gateway; set only when the state is sealed. */
  credential: SealedCredential | null;
  /** 0 when no credential is stored. */
  credentialVersion: number;
}

export interface BundleContent {
  workspace: SnapshotWorkspace;
  publishedAt: Date;
  agents: readonly BundleAgent[];
  upstreams: readonly BundleUpstream[];
}

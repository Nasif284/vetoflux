import type { CredentialState } from "../enums/credential-state.enum.ts";
import type {
  ISealedCredential,
  ISnapshotAgent,
  ISnapshotKey,
  ISnapshotUpstream,
  ISnapshotWorkspace,
} from "./config-snapshot.value-object.ts";

export type BundleKey = Pick<ISnapshotKey, "keyHash" | "mode" | "expiresAt">;

export interface IBundleAgent extends ISnapshotAgent {
  keys: readonly BundleKey[];
}

export interface IBundleUpstream extends Omit<ISnapshotUpstream, "credential" | "needsCredential"> {
  credentialState: CredentialState;
  /** Sealed for the gateway; set only when the state is sealed. */
  credential: ISealedCredential | null;
  /** 0 when no credential is stored. */
  credentialVersion: number;
}

export interface IBundleContent {
  workspace: ISnapshotWorkspace;
  publishedAt: Date;
  agents: readonly IBundleAgent[];
  upstreams: readonly IBundleUpstream[];
}

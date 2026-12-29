import type { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { UpstreamsErrors } from "../errors/upstreams.errors.ts";
import type { UpstreamId } from "./upstream-id.value-object.ts";

const PURPOSE = "vetoflux:upstream-credential:v1";

export interface ICredentialBindingInput {
  workspaceId: WorkspaceId;
  upstreamId: UpstreamId;
  version: number;
}

/** What a sealed credential is bound to; a copy to another row, upstream or workspace fails. */
export class CredentialBinding {
  readonly workspaceId: WorkspaceId;
  readonly upstreamId: UpstreamId;
  readonly version: number;

  private constructor(input: ICredentialBindingInput) {
    this.workspaceId = input.workspaceId;
    this.upstreamId = input.upstreamId;
    this.version = input.version;
  }

  static create(input: ICredentialBindingInput): CredentialBinding {
    if (!Number.isInteger(input.version) || input.version < 1) {
      throw UpstreamsErrors.credentialVersionInvalid();
    }
    return new CredentialBinding(input);
  }

  associatedData(): string {
    return `${PURPOSE}|${this.workspaceId.value}|${this.upstreamId.value}|${String(this.version)}`;
  }
}

import type { ICredentialOpener } from "../../../src/application/ports/services/credential-opener.port.ts";
import type { Upstream } from "../../../src/domain/entities/upstream.entity.ts";
import { EdgeGatewayErrors } from "../../../src/domain/errors/edge-gateway.errors.ts";
import { UpstreamCredential } from "../../../src/domain/value-objects/upstream-credential.value-object.ts";
import type { WorkspaceId } from "../../../src/domain/value-objects/workspace-id.value-object.ts";
import type { EventLog } from "./event-log.ts";

export class FakeCredentialOpener implements ICredentialOpener {
  readonly opened: { workspaceId: string; upstreamId: string }[] = [];
  readonly returned: UpstreamCredential[] = [];
  failing = false;
  readonly #log: EventLog;

  constructor(log: EventLog) {
    this.#log = log;
  }

  open(workspaceId: WorkspaceId, upstream: Upstream): Promise<UpstreamCredential | null> {
    this.#log.add("credential.open");
    this.opened.push({ workspaceId: workspaceId.value, upstreamId: upstream.id });
    if (this.failing) {
      return Promise.reject(EdgeGatewayErrors.gatewayUnavailable());
    }
    const credential = UpstreamCredential.bearer("upstream-secret");
    this.returned.push(credential);
    return Promise.resolve(credential);
  }
}

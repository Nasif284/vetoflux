import {
  GuardedHttpsTransport as SharedHttpsTransport,
  type IGuardedHttpsTransportDeps as ISharedTransportDeps,
  type IGuardedOperation,
} from "@vetoflux/mcp-transport";
import type { IMcpTarget } from "../../../application/ports/services/upstream-mcp-client.port.ts";
import { AuthTypes } from "../../../domain/enums/auth-type.enum.ts";
import { UpstreamsErrors } from "../../../domain/errors/upstreams.errors.ts";
import type { AuthHeaderName } from "../../../domain/value-objects/auth-header-name.value-object.ts";
import type { UpstreamCredential } from "../../../domain/value-objects/upstream-credential.value-object.ts";

export type {
  IGuardedOperation,
  IGuardedRequest,
  IGuardedResponse,
  ITransportLimits,
} from "@vetoflux/mcp-transport";

const USER_AGENT = "vetoflux-sync/1";

export type IGuardedHttpsTransportDeps = Omit<ISharedTransportDeps, "userAgent">;

/** The shared transport, opened with an upstream's own origin and credential. */
export class GuardedHttpsTransport {
  readonly #transport: SharedHttpsTransport;

  constructor(deps: IGuardedHttpsTransportDeps) {
    this.#transport = new SharedHttpsTransport({ ...deps, userAgent: USER_AGENT });
  }

  open(
    target: Pick<IMcpTarget, "baseUrl" | "authHeaderName">,
    credential: UpstreamCredential | null,
  ): IGuardedOperation {
    return this.#transport.open({
      origin: target.baseUrl.origin(),
      credentialHeaders: credentialHeaders(credential, target.authHeaderName),
    });
  }
}

function credentialHeaders(
  credential: UpstreamCredential | null,
  authHeaderName: AuthHeaderName | null,
): Record<string, string> {
  if (credential === null) {
    return {};
  }
  const { authType, secret, username, password } = credential;
  if (authType === AuthTypes.BEARER && secret !== null) {
    return { authorization: `Bearer ${secret.reveal()}` };
  }
  if (authType === AuthTypes.CUSTOM_HEADER && secret !== null && authHeaderName !== null) {
    return { [authHeaderName.value]: secret.reveal() };
  }
  if (authType === AuthTypes.BASIC && username !== null && password !== null) {
    const pair = `${username.reveal()}:${password.reveal()}`;
    return {
      authorization: `Basic ${Buffer.from(pair, "utf8").toString("base64")}`,
    };
  }
  // Security: fail closed, a call never goes out without the credential it should carry.
  throw UpstreamsErrors.credentialUnavailable();
}

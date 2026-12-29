import { AuthTypes } from "../constants/auth-types.ts";
import type { AuthType, IUpstreamSummary } from "../interfaces/upstreams.interfaces.ts";

/** What saving the dialog does to the calls that follow. */
export function rotationEffect(upstream: IUpstreamSummary, nextAuthType: AuthType): string {
  const version = upstream.credentialVersion;
  if (nextAuthType === AuthTypes.NONE) {
    return version === null
      ? "Vetoflux sends no credential to this server."
      : `New calls carry no credential once the change reaches the gateway. v${String(version)} is no longer used.`;
  }
  return version === null
    ? "New calls use it once the change reaches the gateway."
    : `New calls use v${String(version + 1)} once the change reaches the gateway. v${String(version)} is no longer used.`;
}

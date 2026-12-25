import type { LookupAddress } from "node:dns";
import type { LookupFunction } from "node:net";
import { UpstreamSyncFailures } from "../../../domain/enums/upstream-sync-failure.enum.ts";
import { UpstreamRequestError } from "./upstream-request-error.ts";

export type AddressPolicy = (ip: string) => boolean;

/** Returns every address of a host; `resolveWithDns` in production. */
export type ResolveHost = (
  hostname: string,
  options: { all: true },
  callback: (error: NodeJS.ErrnoException | null, addresses: LookupAddress[]) => void,
) => void;

/** A lookup that gives the socket only addresses it has just checked. */
export function createPinnedLookup(
  resolveHost: ResolveHost,
  isAllowedAddress: AddressPolicy,
): LookupFunction {
  return (hostname, options, callback) => {
    resolveHost(hostname, { all: true }, (error, addresses) => {
      const first = error === null ? addresses[0] : undefined;
      if (first === undefined) {
        callback(new UpstreamRequestError(UpstreamSyncFailures.UNREACHABLE), []);
        return;
      }
      // Security: one refused address refuses the host, so a mixed answer cannot reach inside.
      if (!addresses.every(({ address }) => isAllowedAddress(address))) {
        callback(new UpstreamRequestError(UpstreamSyncFailures.BLOCKED_ADDRESS), []);
        return;
      }
      // Security: the socket connects to these addresses, so DNS cannot change after the check.
      if (options.all === true) {
        callback(null, addresses);
      } else {
        callback(null, first.address, first.family);
      }
    });
  };
}

import { Resolver, type LookupAddress } from "node:dns";
import type { ResolveHost } from "./pinned-lookup.ts";

const TRIES = 2;
// Shorter than the transport's connect limit, so a dead DNS server ends the lookup first.
const LIMIT_MS = 3_000;

export interface IDnsResolverSettings {
  limitMs: number;
  /** DNS servers as `ip:port`; the system's own when left out. */
  servers?: readonly string[];
}

/** Looks up A and AAAA records only, so names in /etc/hosts are not found. */
export function createDnsResolver({ limitMs, servers }: IDnsResolverSettings): ResolveHost {
  return (hostname, _options, callback) => {
    // Security: dns.lookup holds a thread until it ends, so slow names could block all of them.
    const resolver = new Resolver({ timeout: Math.ceil(limitMs / TRIES), tries: TRIES });
    if (servers !== undefined) {
      resolver.setServers(servers);
    }
    let hasTimedOut = false;
    const timer = setTimeout(() => {
      hasTimedOut = true;
      resolver.cancel();
    }, limitMs);

    let waiting = 2;
    let failure: NodeJS.ErrnoException | null = null;
    const found: Record<4 | 6, LookupAddress[]> = { 4: [], 6: [] };
    const finish = (family: 4 | 6, error: NodeJS.ErrnoException | null, addresses: string[]) => {
      if (error === null) {
        found[family] = addresses.map((address) => ({ address, family }));
      } else {
        failure = error;
      }
      waiting -= 1;
      if (waiting > 0) {
        return;
      }
      clearTimeout(timer);
      const all = [...found[4], ...found[6]];
      if (hasTimedOut || all.length === 0) {
        callback(failure ?? new Error("The host has no address."), []);
        return;
      }
      callback(null, all);
    };
    resolver.resolve4(hostname, (error, addresses) => {
      finish(4, error, addresses);
    });
    resolver.resolve6(hostname, (error, addresses) => {
      finish(6, error, addresses);
    });
  };
}

export const resolveWithDns: ResolveHost = createDnsResolver({ limitMs: LIMIT_MS });

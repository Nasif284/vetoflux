import type { DomainError } from "@vetoflux/errors";
import { UpstreamId } from "../../domain/value-objects/upstream-id.value-object.ts";

// Security: a malformed id answers the same 404 as an unknown one or another workspace's.
export function checkedUpstreamId(raw: string, notFound: () => DomainError): UpstreamId {
  try {
    return UpstreamId.create(raw);
  } catch {
    throw notFound();
  }
}

import { DomainError } from "@vetoflux/errors";
import type { Role } from "../modules/identity/index.ts";

/** Who is calling, as proved by the access token. */
export interface SignedInUser {
  readonly userId: string;
}

/** Who is calling, in which workspace, with which role (checked for this route's action). */
export interface WorkspaceAccess extends SignedInUser {
  /** The plain UUID, without the public `ws_` prefix. */
  readonly workspaceId: string;
  readonly role: Role;
}

// What the guards found, kept beside the request object rather than written onto it, so no
// other code (or a request field) can set it. Entries vanish with their request.
const signedInUsers = new WeakMap<object, SignedInUser>();
const workspaceAccesses = new WeakMap<object, WorkspaceAccess>();

export function rememberSignedInUser(request: object, user: SignedInUser): void {
  signedInUsers.set(request, user);
}

export function rememberWorkspaceAccess(request: object, access: WorkspaceAccess): void {
  workspaceAccesses.set(request, access);
}

export function findSignedInUser(request: object): SignedInUser | undefined {
  return signedInUsers.get(request);
}

/**
 * The signed-in user, for a route that the guards have let through. Missing means the guards
 * did not run for this route: a wiring bug, so the request fails rather than run unchecked.
 */
export function signedInUserOf(request: object): SignedInUser {
  const user = signedInUsers.get(request);
  if (user === undefined) {
    throw new DomainError("VF_INTERNAL_ERROR", "no signed-in user on a guarded route");
  }
  return user;
}

export function workspaceAccessOf(request: object): WorkspaceAccess {
  const access = workspaceAccesses.get(request);
  if (access === undefined) {
    throw new DomainError("VF_INTERNAL_ERROR", "no workspace access on a guarded route");
  }
  return access;
}

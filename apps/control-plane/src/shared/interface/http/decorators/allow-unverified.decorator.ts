import { SetMetadata, type CustomDecorator } from "@nestjs/common";

export const ALLOW_UNVERIFIED_KEY = "vetoflux:allowUnverified";

/**
 * Lets a signed-in user whose email is not verified yet reach a route (method) or a whole
 * controller (class). Every other authenticated route refuses them. See s4-sign-in.md §3.10.
 */
export function AllowUnverified(): CustomDecorator {
  return SetMetadata(ALLOW_UNVERIFIED_KEY, true);
}

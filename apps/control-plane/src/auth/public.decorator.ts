import { SetMetadata } from "@nestjs/common";
import { PUBLIC_KEY, SIGNED_IN_KEY } from "./route-rule.ts";

/**
 * The route needs no sign-in (sign-up, login, refresh, ...). Every route must say what it
 * needs: a route with no auth decorator stops the app from starting (spec §4.7).
 */
export const Public = (): MethodDecorator & ClassDecorator => SetMetadata(PUBLIC_KEY, true);

/** The route needs a valid access token but no workspace (e.g. resend the verification email). */
export const SignedIn = (): MethodDecorator & ClassDecorator => SetMetadata(SIGNED_IN_KEY, true);

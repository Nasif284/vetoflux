import type {
  Principal,
  RequestAuthenticator,
} from "../../../../src/shared/interface/http/guards/authentication.guard.ts";

/** An authenticator that crashes with a plain Error, like a database failure would. */
export class ThrowingRequestAuthenticator implements RequestAuthenticator {
  authenticate(): Promise<Principal> {
    return Promise.reject(new Error("auth store down: password=hunter2"));
  }
}

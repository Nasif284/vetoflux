import type {
  IPrincipal,
  IRequestAuthenticator,
} from "../../../../src/shared/interface/http/guards/authentication.guard.ts";

export class ThrowingRequestAuthenticator implements IRequestAuthenticator {
  authenticate(): Promise<IPrincipal> {
    return Promise.reject(new Error("auth store down: password=hunter2"));
  }
}

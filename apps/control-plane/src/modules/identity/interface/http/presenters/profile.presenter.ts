import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { IUpdateUserProfileResult } from "../../../application/ports/use-cases/update-user-profile.use-case.port.ts";
import type { IProfileResponse } from "../schemas/profile.response.ts";
import { toPublicUserId } from "./user.presenter.ts";

export function toProfileResponse(result: IUpdateUserProfileResult): IProfileResponse {
  return {
    id: toPublicUserId(UserId.create(result.userId)),
    email: result.email,
    displayName: result.displayName,
    version: result.version,
  };
}

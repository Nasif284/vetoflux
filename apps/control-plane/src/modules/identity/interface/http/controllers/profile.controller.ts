import { Controller, Inject, Patch } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { CurrentUserId } from "../../../../../shared/interface/http/decorators/current-user-id.decorator.ts";
import { Endpoint } from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import { ValidBody } from "../../../../../shared/interface/http/decorators/valid-body.decorator.ts";
import {
  UPDATE_USER_PROFILE,
  type IUpdateUserProfile,
} from "../../../application/ports/use-cases/update-user-profile.use-case.port.ts";
import { ProfileEndpoints } from "../endpoints/profile.endpoints.ts";
import { toProfileResponse } from "../presenters/profile.presenter.ts";
import type { IProfileResponse } from "../schemas/profile.response.ts";
import { UpdateProfileRequest } from "../schemas/update-profile.request.ts";

@ApiTags("me")
@Controller("me")
export class ProfileController {
  readonly #updateUserProfile: IUpdateUserProfile;

  constructor(@Inject(UPDATE_USER_PROFILE) updateUserProfile: IUpdateUserProfile) {
    this.#updateUserProfile = updateUserProfile;
  }

  @Patch()
  @Endpoint(ProfileEndpoints.update)
  async update(
    @CurrentUserId() userId: UserId,
    @ValidBody(UpdateProfileRequest) body: UpdateProfileRequest,
  ): Promise<IProfileResponse> {
    const result = await this.#updateUserProfile.execute({
      userId: userId.value,
      displayName: body.displayName,
      version: body.version,
    });
    return toProfileResponse(result);
  }
}

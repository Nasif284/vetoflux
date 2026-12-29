import { Controller, Get, Inject } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { CurrentUserId } from "../../../../../shared/interface/http/decorators/current-user-id.decorator.ts";
import { Endpoint } from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import {
  GET_CURRENT_USER,
  type IGetCurrentUser,
} from "../../../application/ports/use-cases/workspaces/get-current-user.use-case.port.ts";
import { MeEndpoints } from "../endpoints/me.endpoints.ts";
import { toMeResponse } from "../presenters/me.presenter.ts";
import type { IMeResponse } from "../schemas/me.response.ts";

@ApiTags("me")
@Controller("me")
export class MeController {
  readonly #getCurrentUser: IGetCurrentUser;

  constructor(@Inject(GET_CURRENT_USER) getCurrentUser: IGetCurrentUser) {
    this.#getCurrentUser = getCurrentUser;
  }

  @Get()
  @Endpoint(MeEndpoints.get)
  async get(@CurrentUserId() userId: UserId): Promise<IMeResponse> {
    const result = await this.#getCurrentUser.execute({ userId });
    return toMeResponse(result);
  }
}

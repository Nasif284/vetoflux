import { Controller, Get, Inject } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { CurrentUserId } from "../../../../../shared/interface/http/decorators/current-user-id.decorator.ts";
import { Endpoint } from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import {
  GET_CURRENT_USER,
  type GetCurrentUser,
} from "../../../application/ports/use-cases/workspaces/get-current-user.use-case.port.ts";
import { MeEndpoints } from "../endpoints/me.endpoints.ts";
import { toMeResponse } from "../presenters/me.presenter.ts";
import type { MeResponse } from "../schemas/me.response.ts";

@ApiTags("me")
@Controller("me")
export class MeController {
  readonly #getCurrentUser: GetCurrentUser;

  constructor(@Inject(GET_CURRENT_USER) getCurrentUser: GetCurrentUser) {
    this.#getCurrentUser = getCurrentUser;
  }

  @Get()
  @Endpoint(MeEndpoints.get)
  async get(@CurrentUserId() userId: UserId): Promise<MeResponse> {
    const result = await this.#getCurrentUser.execute({ userId });
    return toMeResponse(result);
  }
}

import { ErrorCodes } from "@vetoflux/errors";
import { ApiBearerAuth, ApiOkResponse, ApiTags } from "@nestjs/swagger";
import { ApiErrors } from "../../../../../shared/interface/http/decorators/api-errors.decorator.ts";
import { Controller, Get, Inject } from "@nestjs/common";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { CurrentPrincipal } from "../../../../../shared/interface/http/decorators/current-principal.decorator.ts";
import type { Principal } from "../../../../../shared/interface/http/guards/authentication.guard.ts";
import {
  GET_CURRENT_USER,
  type GetCurrentUser,
} from "../../../application/ports/use-cases/workspaces/get-current-user.use-case.port.ts";
import { toMeResponse } from "../presenters/me.presenter.ts";
import { type MeResponse, MeResponseDoc } from "../schemas/me.response.ts";

// Not @Public(), and no `{ws}`: any signed-in user may read their own profile and workspaces.
@ApiTags("me")
@ApiBearerAuth()
@Controller("me")
export class MeController {
  readonly #getCurrentUser: GetCurrentUser;

  constructor(@Inject(GET_CURRENT_USER) getCurrentUser: GetCurrentUser) {
    this.#getCurrentUser = getCurrentUser;
  }

  @Get()
  @ApiOkResponse({ type: MeResponseDoc })
  @ApiErrors(ErrorCodes.UNAUTHENTICATED, ErrorCodes.TOKEN_EXPIRED)
  async get(@CurrentPrincipal() principal: Principal): Promise<MeResponse> {
    const result = await this.#getCurrentUser.execute({ userId: UserId.create(principal.userId) });
    return toMeResponse(result);
  }
}

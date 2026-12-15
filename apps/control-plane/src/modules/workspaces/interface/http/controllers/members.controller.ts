import { ErrorCodes } from "@vetoflux/errors";
import {
  ApiBearerAuth,
  ApiBody,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiParam,
  ApiQuery,
  ApiTags,
} from "@nestjs/swagger";
import { ApiErrors } from "../../../../../shared/interface/http/decorators/api-errors.decorator.ts";
import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Patch,
  Req,
} from "@nestjs/common";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { CurrentPrincipal } from "../../../../../shared/interface/http/decorators/current-principal.decorator.ts";
import { CurrentWorkspace } from "../../../../../shared/interface/http/decorators/current-workspace.decorator.ts";
import { RequireWorkspaceAction } from "../../../../../shared/interface/http/decorators/require-workspace-action.decorator.ts";
import {
  ValidBody,
  ValidQuery,
} from "../../../../../shared/interface/http/decorators/valid-body.decorator.ts";
import type { Principal } from "../../../../../shared/interface/http/guards/authentication.guard.ts";
import {
  CHANGE_MEMBER_ROLE,
  type ChangeMemberRole,
} from "../../../application/ports/use-cases/members/change-member-role.use-case.port.ts";
import {
  LIST_MEMBERS,
  type ListMembers,
} from "../../../application/ports/use-cases/members/list-members.use-case.port.ts";
import {
  REMOVE_MEMBER,
  type RemoveMember,
} from "../../../application/ports/use-cases/members/remove-member.use-case.port.ts";
import { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";
import { parseMemberId } from "../ids/member-id.ts";
import { decodeCursor } from "../pagination/cursor.ts";
import { toChangedMemberResponse, toMemberPageResponse } from "../presenters/member.presenter.ts";
import { ChangeMemberRoleRequest } from "../schemas/change-member-role.request.ts";
import { type MemberPageResponse, MemberPageResponseDoc } from "../schemas/member-page.response.ts";
import { type MemberRoleResponse, MemberRoleResponseDoc } from "../schemas/member-role.response.ts";
import { PageRequest } from "../schemas/page.request.ts";
import { WorkspaceActions } from "../../../domain/enums/workspace-action.enum.ts";

// Structural type, no Fastify import; `ip` honours TRUSTED_PROXY_CIDRS (app.factory.ts).
interface ClientRequest {
  ip: string;
}

// No route here is @Public(); the guard checks `{ws}`, the use cases apply the owner rules.
@ApiTags("members")
@ApiBearerAuth()
@ApiParam({
  name: "ws",
  schema: { type: "string", pattern: "^ws_[0-9a-f-]{36}$" },
  description: "Workspace id.",
})
@Controller("workspaces/:ws/members")
export class MembersController {
  readonly #listMembers: ListMembers;
  readonly #changeMemberRole: ChangeMemberRole;
  readonly #removeMember: RemoveMember;

  constructor(
    @Inject(LIST_MEMBERS) listMembers: ListMembers,
    @Inject(CHANGE_MEMBER_ROLE) changeMemberRole: ChangeMemberRole,
    @Inject(REMOVE_MEMBER) removeMember: RemoveMember,
  ) {
    this.#listMembers = listMembers;
    this.#changeMemberRole = changeMemberRole;
    this.#removeMember = removeMember;
  }

  @Get()
  @RequireWorkspaceAction(WorkspaceActions.READ)
  @ApiQuery({ type: PageRequest })
  @ApiOkResponse({ type: MemberPageResponseDoc })
  @ApiErrors(
    ErrorCodes.UNAUTHENTICATED,
    ErrorCodes.TOKEN_EXPIRED,
    ErrorCodes.NOT_FOUND,
    ErrorCodes.FORBIDDEN,
    ErrorCodes.VALIDATION_FAILED,
  )
  async list(
    @ValidQuery(PageRequest) query: PageRequest,
    @CurrentWorkspace() workspaceId: string,
    @CurrentPrincipal() principal: Principal,
  ): Promise<MemberPageResponse> {
    const result = await this.#listMembers.execute({
      workspaceId: WorkspaceId.create(workspaceId),
      userId: UserId.create(principal.userId),
      limit: query.limit === undefined ? undefined : Number(query.limit),
      after: query.cursor === undefined ? undefined : decodeCursor(query.cursor),
    });
    return toMemberPageResponse(result);
  }

  @Patch(":member_id")
  @RequireWorkspaceAction(WorkspaceActions.MANAGE_MEMBERS)
  @HttpCode(HttpStatus.OK)
  @ApiParam({ name: "member_id", schema: { type: "string", pattern: "^mem_[0-9a-f-]{36}$" } })
  @ApiBody({ type: ChangeMemberRoleRequest })
  @ApiOkResponse({ type: MemberRoleResponseDoc })
  @ApiErrors(
    ErrorCodes.UNAUTHENTICATED,
    ErrorCodes.TOKEN_EXPIRED,
    ErrorCodes.NOT_FOUND,
    ErrorCodes.FORBIDDEN,
    ErrorCodes.VALIDATION_FAILED,
    ErrorCodes.PAYLOAD_TOO_LARGE,
    ErrorCodes.VERSION_CONFLICT,
    ErrorCodes.LAST_OWNER,
  )
  async changeRole(
    @Param("member_id") rawMemberId: string,
    @ValidBody(ChangeMemberRoleRequest) body: ChangeMemberRoleRequest,
    @CurrentWorkspace() workspaceId: string,
    @CurrentPrincipal() principal: Principal,
    @Req() request: ClientRequest,
  ): Promise<MemberRoleResponse> {
    const result = await this.#changeMemberRole.execute({
      workspaceId: WorkspaceId.create(workspaceId),
      userId: UserId.create(principal.userId),
      membershipId: parseMemberId(rawMemberId),
      role: body.role,
      version: body.version,
      ip: request.ip === "" ? null : request.ip,
    });
    return toChangedMemberResponse(result);
  }

  @Delete(":member_id")
  @RequireWorkspaceAction(WorkspaceActions.MANAGE_MEMBERS)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiParam({ name: "member_id", schema: { type: "string", pattern: "^mem_[0-9a-f-]{36}$" } })
  @ApiNoContentResponse()
  @ApiErrors(
    ErrorCodes.UNAUTHENTICATED,
    ErrorCodes.TOKEN_EXPIRED,
    ErrorCodes.NOT_FOUND,
    ErrorCodes.FORBIDDEN,
    ErrorCodes.LAST_OWNER,
  )
  async remove(
    @Param("member_id") rawMemberId: string,
    @CurrentWorkspace() workspaceId: string,
    @CurrentPrincipal() principal: Principal,
    @Req() request: ClientRequest,
  ): Promise<void> {
    await this.#removeMember.execute({
      workspaceId: WorkspaceId.create(workspaceId),
      userId: UserId.create(principal.userId),
      membershipId: parseMemberId(rawMemberId),
      ip: request.ip === "" ? null : request.ip,
    });
  }
}

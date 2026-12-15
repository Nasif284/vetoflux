import { Controller, Delete, Get, Inject, Param, Patch, Req } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Endpoint } from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import {
  ValidBody,
  ValidQuery,
} from "../../../../../shared/interface/http/decorators/valid-body.decorator.ts";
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
import {
  CurrentWorkspaceContext,
  type WorkspaceContext,
} from "../decorators/workspace-context.decorator.ts";
import { MembersEndpoints } from "../endpoints/members.endpoints.ts";
import { parseMemberId } from "../ids/member-id.ts";
import { decodeCursor } from "../pagination/cursor.ts";
import { toChangedMemberResponse, toMemberPageResponse } from "../presenters/member.presenter.ts";
import { ChangeMemberRoleRequest } from "../schemas/change-member-role.request.ts";
import type { MemberPageResponse } from "../schemas/member-page.response.ts";
import type { MemberRoleResponse } from "../schemas/member-role.response.ts";
import { PageRequest } from "../schemas/page.request.ts";

// Structural type, no Fastify import; `ip` honours TRUSTED_PROXY_CIDRS (app.factory.ts).
interface ClientRequest {
  ip: string;
}

@ApiTags("members")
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
  @Endpoint(MembersEndpoints.list)
  async list(
    @ValidQuery(PageRequest) query: PageRequest,
    @CurrentWorkspaceContext() context: WorkspaceContext,
  ): Promise<MemberPageResponse> {
    const result = await this.#listMembers.execute({
      ...context,
      limit: query.limit === undefined ? undefined : Number(query.limit),
      after: query.cursor === undefined ? undefined : decodeCursor(query.cursor),
    });
    return toMemberPageResponse(result);
  }

  @Patch(":member_id")
  @Endpoint(MembersEndpoints.changeRole)
  async changeRole(
    @Param("member_id") rawMemberId: string,
    @ValidBody(ChangeMemberRoleRequest) body: ChangeMemberRoleRequest,
    @CurrentWorkspaceContext() context: WorkspaceContext,
    @Req() request: ClientRequest,
  ): Promise<MemberRoleResponse> {
    const result = await this.#changeMemberRole.execute({
      ...context,
      membershipId: parseMemberId(rawMemberId),
      role: body.role,
      version: body.version,
      ip: request.ip === "" ? null : request.ip,
    });
    return toChangedMemberResponse(result);
  }

  @Delete(":member_id")
  @Endpoint(MembersEndpoints.remove)
  async remove(
    @Param("member_id") rawMemberId: string,
    @CurrentWorkspaceContext() context: WorkspaceContext,
    @Req() request: ClientRequest,
  ): Promise<void> {
    await this.#removeMember.execute({
      ...context,
      membershipId: parseMemberId(rawMemberId),
      ip: request.ip === "" ? null : request.ip,
    });
  }
}

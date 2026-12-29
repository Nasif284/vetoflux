import { Controller, Delete, Get, Inject, Param, Patch, Req } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import type { IPage } from "../../../../../shared/interface/http/responses/api-response.ts";
import { Endpoint } from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import {
  ValidBody,
  ValidQuery,
} from "../../../../../shared/interface/http/decorators/valid-body.decorator.ts";
import {
  CHANGE_MEMBER_ROLE,
  type IChangeMemberRole,
} from "../../../application/ports/use-cases/members/change-member-role.use-case.port.ts";
import {
  LIST_MEMBERS,
  type IListMembers,
} from "../../../application/ports/use-cases/members/list-members.use-case.port.ts";
import {
  REMOVE_MEMBER,
  type IRemoveMember,
} from "../../../application/ports/use-cases/members/remove-member.use-case.port.ts";
import {
  CurrentWorkspaceContext,
  type IWorkspaceContext,
} from "../../../../../shared/interface/http/decorators/workspace-context.decorator.ts";
import { MembersEndpoints } from "../endpoints/members.endpoints.ts";
import { parseMemberId } from "../ids/member-id.ts";
import { toChangedMemberResponse, toMemberPage } from "../presenters/member.presenter.ts";
import { ChangeMemberRoleRequest } from "../schemas/change-member-role.request.ts";
import type { IMemberResponse } from "../schemas/member.response.ts";
import type { MemberRoleResponse } from "../schemas/member-role.response.ts";
import {
  PageRequest,
  paginationOf,
} from "../../../../../shared/interface/http/schemas/page.request.ts";

interface IClientRequest {
  ip: string;
}

@ApiTags("members")
@Controller("workspaces/:ws/members")
export class MembersController {
  readonly #listMembers: IListMembers;
  readonly #changeMemberRole: IChangeMemberRole;
  readonly #removeMember: IRemoveMember;

  constructor(
    @Inject(LIST_MEMBERS) listMembers: IListMembers,
    @Inject(CHANGE_MEMBER_ROLE) changeMemberRole: IChangeMemberRole,
    @Inject(REMOVE_MEMBER) removeMember: IRemoveMember,
  ) {
    this.#listMembers = listMembers;
    this.#changeMemberRole = changeMemberRole;
    this.#removeMember = removeMember;
  }

  @Get()
  @Endpoint(MembersEndpoints.list)
  async list(
    @ValidQuery(PageRequest) query: PageRequest,
    @CurrentWorkspaceContext() context: IWorkspaceContext,
  ): Promise<IPage<IMemberResponse>> {
    const result = await this.#listMembers.execute({
      ...context,
      ...paginationOf(query),
    });
    return toMemberPage(result);
  }

  @Patch(":memberId")
  @Endpoint(MembersEndpoints.changeRole)
  async changeRole(
    @Param("memberId") rawMemberId: string,
    @ValidBody(ChangeMemberRoleRequest) body: ChangeMemberRoleRequest,
    @CurrentWorkspaceContext() context: IWorkspaceContext,
    @Req() request: IClientRequest,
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

  @Delete(":memberId")
  @Endpoint(MembersEndpoints.remove)
  async remove(
    @Param("memberId") rawMemberId: string,
    @CurrentWorkspaceContext() context: IWorkspaceContext,
    @Req() request: IClientRequest,
  ): Promise<void> {
    await this.#removeMember.execute({
      ...context,
      membershipId: parseMemberId(rawMemberId),
      ip: request.ip === "" ? null : request.ip,
    });
  }
}

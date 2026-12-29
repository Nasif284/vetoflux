import { Controller, Inject, Post, Req } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Endpoint } from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import { ValidBody } from "../../../../../shared/interface/http/decorators/valid-body.decorator.ts";
import {
  PREVIEW_INVITE,
  type IPreviewInvite,
} from "../../../application/ports/use-cases/invites/preview-invite.use-case.port.ts";
import { InvitePreviewEndpoints } from "../endpoints/invite-preview.endpoints.ts";
import { toInvitePreviewResponse } from "../presenters/invite-preview.presenter.ts";
import type { IInvitePreviewResponse } from "../schemas/invite-preview.response.ts";
import { PreviewInviteRequest } from "../schemas/preview-invite.request.ts";

interface IClientRequest {
  ip: string;
}

@ApiTags("invites")
@Controller("invites")
export class InvitePreviewController {
  readonly #previewInvite: IPreviewInvite;

  constructor(@Inject(PREVIEW_INVITE) previewInvite: IPreviewInvite) {
    this.#previewInvite = previewInvite;
  }

  // Security: the token travels in the body, never in the path or query, so it stays out of logs.
  @Post("preview")
  @Endpoint(InvitePreviewEndpoints.preview)
  async preview(
    @ValidBody(PreviewInviteRequest) body: PreviewInviteRequest,
    @Req() request: IClientRequest,
  ): Promise<IInvitePreviewResponse> {
    const result = await this.#previewInvite.execute({
      token: body.token,
      ip: request.ip === "" ? null : request.ip,
    });
    return toInvitePreviewResponse(result);
  }
}

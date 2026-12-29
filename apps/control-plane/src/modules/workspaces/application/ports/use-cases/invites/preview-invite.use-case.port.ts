import { type InviteRoleName } from "../../../../domain/enums/invite-role.enum.ts";

export interface IPreviewInviteInput {
  token: string;
  ip: string | null;
}

export interface IPreviewInviteResult {
  workspaceName: string;
  inviterDisplayName: string | null;
  email: string;
  role: InviteRoleName;
  expiresAt: Date;
  accountExists: boolean;
}

export interface IPreviewInvite {
  execute(input: IPreviewInviteInput): Promise<IPreviewInviteResult>;
}

export const PREVIEW_INVITE = Symbol("PreviewInvite");

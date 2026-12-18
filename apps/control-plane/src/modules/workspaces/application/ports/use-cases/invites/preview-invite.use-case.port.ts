import { type InviteRoleName } from "../../../../domain/enums/invite-role.enum.ts";

export interface PreviewInviteInput {
  token: string;
  ip: string | null;
}

/** Names are cleaned (`PlainTextName`); `inviterDisplayName` is null when that account is gone. */
export interface PreviewInviteResult {
  workspaceName: string;
  inviterDisplayName: string | null;
  email: string;
  role: InviteRoleName;
  expiresAt: Date;
  accountExists: boolean;
}

export interface PreviewInvite {
  execute(input: PreviewInviteInput): Promise<PreviewInviteResult>;
}

export const PREVIEW_INVITE = Symbol("PreviewInvite");

// An invite as owners and admins see it (spec §3.7). Never the token, its hash or the link: those
// reach only the invited mailbox.
export interface InviteResponse {
  // `inv_` + the invite's dashed lowercase UUID.
  id: string;
  email: string;
  role: string;
  // ISO 8601 UTC.
  expires_at: string;
  // True once `expires_at` has passed, so the dashboard can offer to invite again.
  expired: boolean;
  // ISO 8601 UTC.
  created_at: string;
  // `usr_` + 32 lowercase hex digits: who sent the invite.
  created_by: string;
}

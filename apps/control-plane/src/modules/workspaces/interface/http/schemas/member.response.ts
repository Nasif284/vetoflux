// One member of a workspace (spec §3.7, Q13).
export interface MemberResponse {
  // `mem_` + the membership's dashed lowercase UUID; the `{member_id}` of PATCH and DELETE.
  id: string;
  // `usr_` + 32 lowercase hex digits.
  user_id: string;
  email: string;
  display_name: string;
  role: string;
  // Send it back on PATCH; a stale one is 409 VF_VERSION_CONFLICT.
  version: number;
  // ISO 8601 UTC.
  joined_at: string;
}

import type { InviteResponse } from "./invite.response.ts";

// One page of `GET /workspaces/{ws}/invites`. Pass `next_cursor` back as `?cursor=`; null on the
// last page.
export interface InvitePageResponse {
  items: InviteResponse[];
  next_cursor: string | null;
}

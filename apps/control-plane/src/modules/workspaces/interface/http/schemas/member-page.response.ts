import type { MemberResponse } from "./member.response.ts";

// One page of `GET /workspaces/{ws}/members`. Pass `next_cursor` back as `?cursor=`; null on the
// last page.
export interface MemberPageResponse {
  items: MemberResponse[];
  next_cursor: string | null;
}

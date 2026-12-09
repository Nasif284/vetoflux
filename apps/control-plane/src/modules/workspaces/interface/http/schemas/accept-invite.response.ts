// The workspace the caller joined (or already belonged to) and their role in it.
export interface AcceptInviteResponse {
  // `ws_` + the dashed lowercase UUID.
  workspace_id: string;
  role: string;
}

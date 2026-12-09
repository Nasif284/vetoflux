// `GET /me`: the signed-in user and every active workspace they belong to (spec §3.7).
export interface MeResponse {
  user: {
    // `usr_` + 32 lowercase hex digits.
    id: string;
    email: string;
    display_name: string;
  };
  workspaces: {
    // `ws_` + the dashed lowercase UUID.
    id: string;
    slug: string;
    name: string;
    role: string;
  }[];
}

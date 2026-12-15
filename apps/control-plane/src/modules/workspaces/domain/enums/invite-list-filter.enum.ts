// The `status` filter of GET /invites; only open invites can be listed today.
export const InviteListFilters = Object.freeze({
  OPEN: "open",
} as const);

export type InviteListFilter = (typeof InviteListFilters)[keyof typeof InviteListFilters];

export const INVITE_LIST_FILTER_VALUES: readonly InviteListFilter[] = Object.freeze(
  Object.values(InviteListFilters),
);

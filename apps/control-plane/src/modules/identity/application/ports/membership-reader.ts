export interface MembershipReader {
  /**
   * The user's role in the workspace, or null if they are not a member.
   * A plain string, exactly as stored: the caller checks it with `isAllowed`, which denies any
   * value it does not know (fail closed).
   */
  findRole(userId: string, workspaceId: string): Promise<string | null>;
}

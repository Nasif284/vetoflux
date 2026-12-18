/** The inviter of the invite whose token the caller holds; reads nothing else of their account. */
export interface InviterRepository {
  /** Null once the inviter is no longer a member of the invite's workspace, or is gone. */
  displayNameOfHeldInvite(): Promise<string | null>;
}

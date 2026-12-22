export interface InviterRepository {
  displayNameOfHeldInvite(): Promise<string | null>;
}

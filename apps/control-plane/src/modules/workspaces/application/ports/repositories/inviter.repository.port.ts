export interface IInviterRepository {
  displayNameOfHeldInvite(): Promise<string | null>;
}

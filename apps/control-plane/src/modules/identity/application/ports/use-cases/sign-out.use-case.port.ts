export interface SignOutInput {
  /** The refresh cookie's value; null when the request had no cookie. */
  refreshToken: string | null;
}

export interface SignOut {
  execute(input: SignOutInput): Promise<void>;
}

export const SIGN_OUT = Symbol("SignOut");

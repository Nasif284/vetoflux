export interface SignOutInput {
  refreshToken: string | null;
}

export interface SignOut {
  execute(input: SignOutInput): Promise<void>;
}

export const SIGN_OUT = Symbol("SignOut");

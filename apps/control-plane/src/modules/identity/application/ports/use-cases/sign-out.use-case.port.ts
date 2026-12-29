export interface ISignOutInput {
  refreshToken: string | null;
}

export interface ISignOut {
  execute(input: ISignOutInput): Promise<void>;
}

export const SIGN_OUT = Symbol("SignOut");

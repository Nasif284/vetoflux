export interface IResetPasswordInput {
  token: string;
  password: string;
  ip: string | null;
}

export interface IResetPassword {
  execute(input: IResetPasswordInput): Promise<void>;
}

export const RESET_PASSWORD = Symbol("ResetPassword");

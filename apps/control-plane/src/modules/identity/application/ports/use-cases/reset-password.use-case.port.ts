export interface ResetPasswordInput {
  token: string;
  password: string;
  ip: string | null;
}

export interface ResetPassword {
  execute(input: ResetPasswordInput): Promise<void>;
}

export const RESET_PASSWORD = Symbol("ResetPassword");

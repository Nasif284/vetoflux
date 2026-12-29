export interface IRequestPasswordResetInput {
  email: string;
  ip: string | null;
}

export interface IRequestPasswordReset {
  execute(input: IRequestPasswordResetInput): Promise<void>;
}

export const REQUEST_PASSWORD_RESET = Symbol("RequestPasswordReset");

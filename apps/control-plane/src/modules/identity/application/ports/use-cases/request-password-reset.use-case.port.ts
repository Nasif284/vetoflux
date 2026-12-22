export interface RequestPasswordResetInput {
  email: string;
  ip: string | null;
}

export interface RequestPasswordReset {
  execute(input: RequestPasswordResetInput): Promise<void>;
}

export const REQUEST_PASSWORD_RESET = Symbol("RequestPasswordReset");

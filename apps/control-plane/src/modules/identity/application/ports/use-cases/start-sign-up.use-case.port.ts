export interface StartSignUpInput {
  email: string;
  ip: string | null;
}

export interface StartSignUp {
  execute(input: StartSignUpInput): Promise<void>;
}

export const START_SIGN_UP = Symbol("StartSignUp");

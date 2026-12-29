export interface IStartSignUpInput {
  email: string;
  ip: string | null;
}

export interface IStartSignUp {
  execute(input: IStartSignUpInput): Promise<void>;
}

export const START_SIGN_UP = Symbol("StartSignUp");

import type { IIssuedSession } from "./issue-session.use-case.port.ts";
import type { User } from "../../../domain/entities/user.entity.ts";

export interface ICompleteSignUpInput {
  token: string;
  password: string;
  displayName: string;
  ip: string | null;
  userAgent: string | null;
}

export interface ICompleteSignUpResult {
  user: User;
  session: IIssuedSession;
}

export interface ICompleteSignUp {
  execute(input: ICompleteSignUpInput): Promise<ICompleteSignUpResult>;
}

export const COMPLETE_SIGN_UP = Symbol("CompleteSignUp");

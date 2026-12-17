import type { IssuedSession } from "./issue-session.use-case.port.ts";
import type { User } from "../../../domain/entities/user.entity.ts";

export interface CompleteSignUpInput {
  token: string;
  password: string;
  displayName: string;
  ip: string | null;
  userAgent: string | null;
}

export interface CompleteSignUpResult {
  user: User;
  session: IssuedSession;
}

export interface CompleteSignUp {
  execute(input: CompleteSignUpInput): Promise<CompleteSignUpResult>;
}

export const COMPLETE_SIGN_UP = Symbol("CompleteSignUp");

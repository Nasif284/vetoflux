import type { IIssuedSession } from "./issue-session.use-case.port.ts";
import type { User } from "../../../domain/entities/user.entity.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";

export interface ISignInWithPasswordInput {
  email: string;
  password: string;
  ip: string | null;
  userAgent: string | null;
}

export interface ISignInWithPasswordResult {
  userId: UserId;
  user: User;
  session: IIssuedSession;
}

export interface ISignInWithPassword {
  execute(input: ISignInWithPasswordInput): Promise<ISignInWithPasswordResult>;
}

export const SIGN_IN_WITH_PASSWORD = Symbol("SignInWithPassword");

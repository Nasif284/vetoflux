import type { IssuedSession } from "./issue-session.use-case.port.ts";
import type { User } from "../../../domain/entities/user.entity.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";

export interface SignInWithPasswordInput {
  email: string;
  password: string;
  ip: string | null;
  userAgent: string | null;
}

export interface SignInWithPasswordResult {
  userId: UserId;
  user: User;
  session: IssuedSession;
}

export interface SignInWithPassword {
  execute(input: SignInWithPasswordInput): Promise<SignInWithPasswordResult>;
}

export const SIGN_IN_WITH_PASSWORD = Symbol("SignInWithPassword");

export interface CheckAccountExistsInput {
  email: string;
}

export interface CheckAccountExistsResult {
  exists: boolean;
}

/** Security: only for callers that already hold proof of the mailbox, such as an invite token. */
export interface CheckAccountExists {
  execute(input: CheckAccountExistsInput): Promise<CheckAccountExistsResult>;
}

export const CHECK_ACCOUNT_EXISTS = Symbol("CheckAccountExists");

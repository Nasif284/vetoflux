export interface ICheckAccountExistsInput {
  email: string;
}

export interface ICheckAccountExistsResult {
  exists: boolean;
}

/** Security: only for callers that already hold proof of the mailbox, such as an invite token. */
export interface ICheckAccountExists {
  execute(input: ICheckAccountExistsInput): Promise<ICheckAccountExistsResult>;
}

export const CHECK_ACCOUNT_EXISTS = Symbol("CheckAccountExists");

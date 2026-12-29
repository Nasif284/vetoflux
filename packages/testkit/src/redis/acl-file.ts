export interface IAclPasswords {
  admin: string;
  s4Control: string;
}

const S4_CONTROL_RULES =
  "resetchannels -@all ~cfg:* &cfg:v1:changed " +
  "+set +hset +hget +hmget +exists +del +expire +persist +evalsha +script|load +publish +ping";

const PASSWORD = /^[0-9a-f]{64}$/;

export function buildAclFile(passwords: IAclPasswords): string {
  // Security: a space or newline in a password would add ACL rules or users.
  for (const key of ["admin", "s4Control"] as const) {
    if (!PASSWORD.test(passwords[key])) {
      throw new Error(`buildAclFile: ${key} password must be 64 lower-case hex characters`);
    }
  }
  return (
    `user default on >${passwords.admin} ~* &* +@all\n` +
    `user s4_control on >${passwords.s4Control} ${S4_CONTROL_RULES}\n`
  );
}

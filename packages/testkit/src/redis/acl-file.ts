export interface IAclPasswords {
  admin: string;
  s4Control: string;
  s1Gateway: string;
}

const S4_CONTROL_RULES =
  "resetchannels -@all ~cfg:* &cfg:v1:changed " +
  "+set +hset +hget +hmget +exists +del +expire +persist +evalsha +script|load +publish +ping";

// Security: read-only (%R~), so a compromised gateway cannot change keys, grants or bundles.
const S1_GATEWAY_RULES =
  "resetchannels -@all %R~cfg:* &cfg:v1:changed +get +hmget +subscribe +ping";

const PASSWORD = /^[0-9a-f]{64}$/;

export function buildAclFile(passwords: IAclPasswords): string {
  // Security: a space or newline in a password would add ACL rules or users.
  for (const key of ["admin", "s4Control", "s1Gateway"] as const) {
    if (!PASSWORD.test(passwords[key])) {
      throw new Error(`buildAclFile: ${key} password must be 64 lower-case hex characters`);
    }
  }
  return (
    `user default on >${passwords.admin} ~* &* +@all\n` +
    `user s4_control on >${passwords.s4Control} ${S4_CONTROL_RULES}\n` +
    `user s1_gateway on >${passwords.s1Gateway} ${S1_GATEWAY_RULES}\n`
  );
}

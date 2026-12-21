import type { SecretText } from "../../../../../shared/domain/value-objects/secret-text.value-object.ts";

export interface AgentKeySecretGenerator {
  /** 43 base64url characters (32 random bytes): the part of a key after `vf_<mode>_`. */
  random(): SecretText;
}

import { SecretText } from "../../../../shared/domain/value-objects/secret-text.value-object.ts";
import type { AgentKeyMode } from "../enums/agent-key-mode.enum.ts";
import { AgentsErrors } from "../errors/agents.errors.ts";
import { AgentKeyPrefix } from "../value-objects/agent-key-prefix.value-object.ts";

// 32 random bytes in base64url without padding: 43 characters, 256 bits.
const RANDOM_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const PREFIX_LENGTH = 12;

/** Builds agent keys `vf_<mode>_<random>`; pure: the randomness comes from the caller. */
export const KeyFormat = {
  PREFIX_LENGTH,

  compose(mode: AgentKeyMode, random: SecretText): SecretText {
    if (!RANDOM_PATTERN.test(random.reveal())) {
      throw AgentsErrors.keyMaterialInvalid();
    }
    return SecretText.of(`vf_${mode}_${random.reveal()}`);
  },

  prefixOf(fullKey: SecretText): AgentKeyPrefix {
    return AgentKeyPrefix.create(fullKey.reveal().slice(0, PREFIX_LENGTH));
  },
} as const;

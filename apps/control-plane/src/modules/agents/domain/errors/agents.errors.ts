import { DomainError, ErrorCodes, ErrorRules, type ErrorRule } from "@vetoflux/errors";

function invalid(message: string, field: string, rule: ErrorRule): DomainError {
  return new DomainError(ErrorCodes.VALIDATION_FAILED, message, { details: [{ field, rule }] });
}

export const AgentsErrors = {
  agentIdInvalid: () => invalid("Agent ID is not a valid UUID.", "agentId", ErrorRules.UUID),

  agentKeyIdInvalid: () => invalid("Key ID is not a valid UUID.", "keyId", ErrorRules.UUID),

  upstreamIdInvalid: () =>
    invalid("Upstream ID is not a valid UUID.", "upstreamId", ErrorRules.UUID),

  nameInvalid: () =>
    invalid(
      "Name must be 2 to 50 lower-case letters, digits or hyphens.",
      "name",
      ErrorRules.PATTERN,
    ),

  descriptionInvalid: (rule: ErrorRule) =>
    invalid("Description must be at most 500 characters.", "description", rule),

  limitsInvalid: (field: string, rule: ErrorRule) =>
    invalid("An agent limit is out of range.", field, rule),

  grantInvalid: (field: string, rule: ErrorRule) =>
    invalid("The grant settings are not valid for this upstream.", field, rule),

  keyExpiryInvalid: () =>
    invalid(
      "Key expiry must be in the future and at most 365 days ahead.",
      "expiresAt",
      ErrorRules.RANGE,
    ),

  // Security: one answer for unknown ids and ids of another workspace.
  agentNotFound: () => new DomainError(ErrorCodes.NOT_FOUND, "Agent not found."),

  // Security: one answer for unknown ids and ids of another workspace.
  keyNotFound: () => new DomainError(ErrorCodes.NOT_FOUND, "Key not found."),

  // Security: one answer for unknown ids and ids of another workspace.
  upstreamNotFound: () => new DomainError(ErrorCodes.NOT_FOUND, "Upstream not found."),

  grantNotFound: () => new DomainError(ErrorCodes.NOT_FOUND, "Grant not found."),

  agentNameTaken: () =>
    new DomainError(ErrorCodes.CONFLICT, "An agent with this name already exists."),

  agentArchived: () => new DomainError(ErrorCodes.CONFLICT, "The agent is archived."),

  keyAlreadyRevoked: () => new DomainError(ErrorCodes.CONFLICT, "The key is already revoked."),

  keyLimitReached: () =>
    new DomainError(ErrorCodes.KEY_LIMIT, "The agent already has two active keys."),

  grantLimitReached: () =>
    new DomainError(ErrorCodes.CONFLICT, "The workspace already has 2000 grants."),

  grantedToolNameLimitReached: () =>
    new DomainError(ErrorCodes.CONFLICT, "The workspace's grants already list 10000 tool names."),

  versionConflict: () =>
    new DomainError(ErrorCodes.VERSION_CONFLICT, "The agent was changed by someone else."),

  keyMaterialInvalid: () =>
    new DomainError(ErrorCodes.INTERNAL, "Generated key material is malformed."),
};

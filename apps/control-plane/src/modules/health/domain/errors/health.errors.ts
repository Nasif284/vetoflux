import { DomainError, ErrorCodes, ErrorRules } from "@vetoflux/errors";

export const HealthErrors = {
  draining: () => new DomainError(ErrorCodes.DEPENDENCY_UNAVAILABLE, "Not ready"),

  checksFailed: (checkNames: readonly string[]) =>
    new DomainError(ErrorCodes.DEPENDENCY_UNAVAILABLE, "Not ready", {
      details: checkNames.map((name) => ({ field: name, rule: ErrorRules.UNAVAILABLE })),
    }),
};

import { DomainError, ErrorCodes, ErrorRules } from "@vetoflux/errors";

/** Every error the health module throws. */
export const HealthErrors = {
  draining: () => new DomainError(ErrorCodes.DEPENDENCY_UNAVAILABLE, "Not ready"),

  // Security: check names only; a probe's error text may hold hosts or login names.
  checksFailed: (checkNames: readonly string[]) =>
    new DomainError(ErrorCodes.DEPENDENCY_UNAVAILABLE, "Not ready", {
      details: checkNames.map((name) => ({ field: name, rule: ErrorRules.UNAVAILABLE })),
    }),
};

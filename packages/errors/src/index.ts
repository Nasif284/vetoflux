export { ERROR_CODES, type ErrorCode } from "./generated/codes.ts";
export { type ErrorDetail } from "./error-detail.ts";
export { DomainError, isDomainError, type DomainErrorOptions } from "./domain-error.ts";
export {
  VetofluxError,
  isVetofluxError,
  type VetofluxErrorJSON,
  type VetofluxErrorOptions,
} from "./vetoflux-error.ts";

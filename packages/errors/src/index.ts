export { ERROR_CODES, ErrorCodes, type ErrorCode } from "./generated/codes.ts";
export { ErrorRules, type ErrorRule } from "./error-rules.ts";
export { copyErrorDetail, type IErrorDetail } from "./error-detail.ts";
export { DomainError, isDomainError, type IDomainErrorOptions } from "./domain-error.ts";
export {
  VetofluxError,
  isVetofluxError,
  type IVetofluxErrorJSON,
  type IVetofluxErrorOptions,
} from "./vetoflux-error.ts";

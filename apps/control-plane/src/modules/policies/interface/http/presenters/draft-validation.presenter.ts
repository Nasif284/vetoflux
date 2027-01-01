import type { IValidateDraftResult } from "../../../application/ports/use-cases/validate-draft.use-case.port.ts";
import type { IDraftValidationResponse } from "../schemas/draft-validation.response.ts";

export function toDraftValidationResponse(result: IValidateDraftResult): IDraftValidationResponse {
  return {
    versionNo: result.versionNo,
    version: result.version,
    validatedAt: result.validatedAt.toISOString(),
    warnings: result.warnings.map(({ code, ruleKey, line, column }) => ({
      code,
      ruleKey,
      line,
      column,
    })),
  };
}

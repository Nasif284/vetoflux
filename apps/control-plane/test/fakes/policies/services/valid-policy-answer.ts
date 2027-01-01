import type {
  ICompiledBundleContent,
  IPolicyToValidate,
  IPolicyValidatorAnswer,
} from "../../../../src/modules/policies/application/ports/services/policy-validator.port.ts";

export const BUNDLE_BYTES: readonly number[] = [1, 2, 3, 4];
// The use case only compares the two hashes; the real adapter computes one of them.
export const BUNDLE_HASH: readonly number[] = Array.from({ length: 32 }, () => 7);

export function bundleContentFor(policy: IPolicyToValidate): ICompiledBundleContent {
  return {
    formatVersion: 1,
    workspaceId: policy.workspaceId.value,
    policyVersionId: policy.versionId.value,
    policyVersionNo: policy.versionNo.value,
    rules: policy.rules.map((rule) => ({
      key: rule.key.value,
      priority: rule.priority,
      expression: rule.expression.value,
      action: rule.action,
      approvalRoute: rule.approvalRoute?.value ?? "",
      agentMessage: rule.agentMessage?.value ?? "",
      isEnabled: rule.isEnabled,
    })),
  };
}

/** The answer S4 accepts for this request; each unhappy test changes one thing of it. */
export function validAnswerFor(
  policy: IPolicyToValidate,
  bundle: Partial<IPolicyValidatorAnswer["bundle"]> = {},
): IPolicyValidatorAnswer {
  return {
    isValid: true,
    errors: [],
    warnings: [],
    bundle: {
      bytes: Uint8Array.from(BUNDLE_BYTES),
      statedHash: Uint8Array.from(BUNDLE_HASH),
      computedHash: Uint8Array.from(BUNDLE_HASH),
      content: bundleContentFor(policy),
      ...bundle,
    },
  };
}

export function refusalOf(
  errors: IPolicyValidatorAnswer["errors"],
  warnings: IPolicyValidatorAnswer["warnings"] = [],
): IPolicyValidatorAnswer {
  return {
    isValid: false,
    errors,
    warnings,
    bundle: {
      bytes: new Uint8Array(),
      statedHash: new Uint8Array(),
      computedHash: new Uint8Array(),
      content: null,
    },
  };
}

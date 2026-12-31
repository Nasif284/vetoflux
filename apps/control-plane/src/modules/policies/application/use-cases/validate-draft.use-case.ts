import type { PolicyVersion } from "../../domain/entities/policy-version.entity.ts";
import { PoliciesErrors } from "../../domain/errors/policies.errors.ts";
import { policyWarnings } from "../../domain/services/policy-warnings.ts";
import { RuleSet } from "../../domain/services/rule-set.ts";
import type { CompiledPolicy } from "../../domain/value-objects/compiled-policy.value-object.ts";
import type { IClock } from "../ports/services/clock.port.ts";
import type { IPoliciesTransaction } from "../ports/services/policies-transaction.port.ts";
import type { IPolicyValidator } from "../ports/services/policy-validator.port.ts";
import type { IValidationRateLimiter } from "../ports/services/validation-rate-limiter.port.ts";
import type { IValidationSlots } from "../ports/services/validation-slots.port.ts";
import type {
  IValidateDraft,
  IValidateDraftInput,
  IValidateDraftResult,
} from "../ports/use-cases/validate-draft.use-case.port.ts";
import { checkValidatorAnswer, type IAskedDraft } from "./check-validator-answer.ts";

const BUSY_RETRY_SECONDS = 5;

export interface IValidateDraftDeps {
  transaction: IPoliciesTransaction;
  validator: IPolicyValidator;
  slots: IValidationSlots;
  rateLimiter: IValidationRateLimiter;
  clock: IClock;
}

export class ValidateDraftUseCase implements IValidateDraft {
  readonly #deps: IValidateDraftDeps;

  constructor(deps: IValidateDraftDeps) {
    this.#deps = deps;
  }

  async execute(input: IValidateDraftInput): Promise<IValidateDraftResult> {
    const caller = { workspaceId: input.workspaceId, userId: input.userId };
    // Security: S2 also judges live calls, so a loop of heavy drafts must not slow those down.
    const release = this.#deps.slots.acquire(caller);
    if (release === null) {
      throw PoliciesErrors.validationRateLimited(BUSY_RETRY_SECONDS);
    }
    try {
      const { allowed, retryAfterSeconds } = await this.#deps.rateLimiter.hit(caller);
      if (!allowed) {
        throw PoliciesErrors.validationRateLimited(retryAfterSeconds);
      }
      return await this.#validate(input);
    } finally {
      release();
    }
  }

  async #validate(input: IValidateDraftInput): Promise<IValidateDraftResult> {
    const asked = await this.#loadDraft(input);
    const { draft } = asked;
    const enabled = asked.rules.rules.filter((rule) => rule.isEnabled);
    // Security: S2 calls an empty policy valid, but published it would allow almost every call.
    if (enabled.length === 0) {
      throw PoliciesErrors.noEnabledRule();
    }
    // Outside any transaction, because S2 may take seconds.
    const answer = await this.#deps.validator.validate({
      requestId: input.requestId,
      workspaceId: input.workspaceId,
      versionId: draft.id,
      versionNo: draft.versionNo,
      rules: enabled,
    });
    const { policy, warnings } = checkValidatorAnswer(asked, answer);
    const validatedAt = await this.#save(input, draft, policy);
    const ownWarnings = policyWarnings(enabled).map(({ code, ruleKey }) => ({
      code,
      ruleKey,
      line: null,
      column: null,
    }));
    return {
      versionNo: draft.versionNo.value,
      version: draft.version,
      validatedAt,
      warnings: [...warnings, ...ownWarnings],
    };
  }

  #loadDraft({ workspaceId, userId }: IValidateDraftInput): Promise<IAskedDraft> {
    return this.#deps.transaction.asWorkspace({ workspaceId, userId }, async (repositories) => {
      // Before the rules: an edit between the two reads then shows as another version on saving.
      const draft = await repositories.versions.findDraft(workspaceId);
      if (draft === null) {
        throw PoliciesErrors.draftNotFound();
      }
      const rules = RuleSet.create(await repositories.rules.listOf(workspaceId, draft.id));
      return { draft, rules };
    });
  }

  #save(
    { workspaceId, userId }: IValidateDraftInput,
    asked: PolicyVersion,
    policy: CompiledPolicy,
  ): Promise<Date> {
    return this.#deps.transaction.asWorkspace({ workspaceId, userId }, async ({ versions }) => {
      const draft = await versions.findDraftForUpdate(workspaceId);
      // Security: S2 checked the rules of this one edit, so no other edit may carry its bundle.
      if (draft === null || !draft.id.equals(asked.id) || draft.version !== asked.version) {
        throw PoliciesErrors.draftChangedDuringValidation();
      }
      const now = this.#deps.clock.now();
      draft.recordValidation(now);
      await versions.saveValidation(draft, policy);
      return now;
    });
  }
}

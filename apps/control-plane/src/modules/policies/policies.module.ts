import { Inject, Module, type OnApplicationShutdown } from "@nestjs/common";
import type { Logger } from "@vetoflux/logger";
import type { PrismaClient } from "../../generated/prisma/client.ts";
import { CONFIG } from "../../shared/infrastructure/config/config.module.ts";
import {
  policyEngineTlsFiles,
  type ControlPlaneConfig,
} from "../../shared/infrastructure/config/control-plane-config.ts";
import { LOGGER } from "../../shared/infrastructure/logging/logger.module.ts";
import { PrismaRateLimiter } from "../../shared/infrastructure/prisma/prisma-rate-limiter.ts";
import { PRISMA_CLIENT } from "../../shared/infrastructure/prisma/prisma.module.ts";
import { SystemClock } from "../../shared/infrastructure/system/system-clock.ts";
import { UuidV7IdGenerator } from "../../shared/infrastructure/system/uuidv7-id-generator.ts";
import type { IRuleTemplateRepository } from "./application/ports/repositories/rule-template.repository.port.ts";
import type { IClock } from "./application/ports/services/clock.port.ts";
import type { IIdGenerator } from "./application/ports/services/id-generator.port.ts";
import type { IPoliciesTransaction } from "./application/ports/services/policies-transaction.port.ts";
import type { IPolicyValidator } from "./application/ports/services/policy-validator.port.ts";
import type { IPublicationReporter } from "./application/ports/services/publication-reporter.port.ts";
import type { IValidationRateLimiter } from "./application/ports/services/validation-rate-limiter.port.ts";
import type { IValidationReporter } from "./application/ports/services/validation-reporter.port.ts";
import type { IValidationSlots } from "./application/ports/services/validation-slots.port.ts";
import {
  CREATE_DRAFT,
  type ICreateDraft,
} from "./application/ports/use-cases/create-draft.use-case.port.ts";
import {
  DISCARD_DRAFT,
  type IDiscardDraft,
} from "./application/ports/use-cases/discard-draft.use-case.port.ts";
import {
  GET_DRAFT,
  type IGetDraft,
} from "./application/ports/use-cases/get-draft.use-case.port.ts";
import {
  GET_ACTIVE_POLICY,
  type IGetActivePolicy,
} from "./application/ports/use-cases/get-active-policy.use-case.port.ts";
import {
  GET_POLICY_VERSION,
  type IGetPolicyVersion,
} from "./application/ports/use-cases/get-policy-version.use-case.port.ts";
import {
  LIST_POLICY_VERSIONS,
  type IListPolicyVersions,
} from "./application/ports/use-cases/list-policy-versions.use-case.port.ts";
import {
  LIST_RULE_TEMPLATES,
  type IListRuleTemplates,
} from "./application/ports/use-cases/list-rule-templates.use-case.port.ts";
import {
  PUBLISH_DRAFT,
  type IPublishDraft,
} from "./application/ports/use-cases/publish-draft.use-case.port.ts";
import {
  UPDATE_DRAFT,
  type IUpdateDraft,
} from "./application/ports/use-cases/update-draft.use-case.port.ts";
import {
  VALIDATE_DRAFT,
  type IValidateDraft,
} from "./application/ports/use-cases/validate-draft.use-case.port.ts";
import { CreateDraftUseCase } from "./application/use-cases/create-draft.use-case.ts";
import { DiscardDraftUseCase } from "./application/use-cases/discard-draft.use-case.ts";
import { GetDraftUseCase } from "./application/use-cases/get-draft.use-case.ts";
import { GetActivePolicyUseCase } from "./application/use-cases/get-active-policy.use-case.ts";
import { GetPolicyVersionUseCase } from "./application/use-cases/get-policy-version.use-case.ts";
import { ListPolicyVersionsUseCase } from "./application/use-cases/list-policy-versions.use-case.ts";
import { ListRuleTemplatesUseCase } from "./application/use-cases/list-rule-templates.use-case.ts";
import { PublishDraftUseCase } from "./application/use-cases/publish-draft.use-case.ts";
import { UpdateDraftUseCase } from "./application/use-cases/update-draft.use-case.ts";
import { ValidateDraftUseCase } from "./application/use-cases/validate-draft.use-case.ts";
import { PrismaRuleTemplateRepository } from "./infrastructure/repositories/prisma-rule-template.repository.ts";
import { GrpcPolicyValidator } from "./infrastructure/services/grpc/grpc-policy-validator.ts";
import { policyEngineCredentials } from "./infrastructure/services/grpc/policy-engine-credentials.ts";
import {
  InProcessValidationSlots,
  type IValidationSlotLimits,
} from "./infrastructure/services/in-process-validation-slots.ts";
import { LogPublicationReporter } from "./infrastructure/services/logging/log-publication-reporter.ts";
import { LogValidationReporter } from "./infrastructure/services/logging/log-validation-reporter.ts";
import { PrismaPoliciesTransaction } from "./infrastructure/services/prisma/prisma-policies-transaction.ts";
import { PrismaValidationRateLimiter } from "./infrastructure/services/prisma/prisma-validation-rate-limiter.ts";
import { PolicyDraftsController } from "./interface/http/controllers/policy-drafts.controller.ts";
import { PolicyVersionsController } from "./interface/http/controllers/policy-versions.controller.ts";
import { RuleTemplatesController } from "./interface/http/controllers/rule-templates.controller.ts";

const CLOCK = Symbol("Clock");
const ID_GENERATOR = Symbol("IdGenerator");
const POLICIES_TRANSACTION = Symbol("PoliciesTransaction");
const RULE_TEMPLATE_REPOSITORY = Symbol("RuleTemplateRepository");
const POLICY_VALIDATOR = Symbol("PolicyValidator");
const VALIDATION_SLOTS = Symbol("ValidationSlots");
const VALIDATION_RATE_LIMITER = Symbol("ValidationRateLimiter");
const VALIDATION_REPORTER = Symbol("ValidationReporter");
const PUBLICATION_REPORTER = Symbol("PublicationReporter");

// One second more than the policy engine gives itself, so its own answer comes first.
const VALIDATION_TIMEOUT_MS = 5_000;

// Security: the policy engine also judges live calls, which validations must not slow down.
const SLOT_LIMITS: IValidationSlotLimits = { perWorkspace: 1, perUser: 2, total: 4 };

@Module({
  controllers: [PolicyDraftsController, PolicyVersionsController, RuleTemplatesController],
  providers: [
    { provide: CLOCK, useFactory: (): IClock => new SystemClock() },
    { provide: ID_GENERATOR, useFactory: (): IIdGenerator => new UuidV7IdGenerator() },
    {
      provide: POLICIES_TRANSACTION,
      useFactory: (prisma: PrismaClient, ids: IIdGenerator): IPoliciesTransaction =>
        new PrismaPoliciesTransaction(prisma, { newId: () => ids.newId() }),
      inject: [PRISMA_CLIENT, ID_GENERATOR],
    },
    {
      provide: RULE_TEMPLATE_REPOSITORY,
      useFactory: (prisma: PrismaClient): IRuleTemplateRepository =>
        new PrismaRuleTemplateRepository(prisma),
      inject: [PRISMA_CLIENT],
    },
    {
      provide: POLICY_VALIDATOR,
      useFactory: (config: ControlPlaneConfig): GrpcPolicyValidator =>
        new GrpcPolicyValidator({
          address: config.POLICY_ENGINE_ADDRESS,
          credentials: policyEngineCredentials(policyEngineTlsFiles(config)),
          timeoutMs: VALIDATION_TIMEOUT_MS,
        }),
      inject: [CONFIG],
    },
    {
      provide: VALIDATION_SLOTS,
      useFactory: (): IValidationSlots => new InProcessValidationSlots(SLOT_LIMITS),
    },
    {
      provide: VALIDATION_RATE_LIMITER,
      useFactory: (prisma: PrismaClient, clock: IClock): IValidationRateLimiter =>
        new PrismaValidationRateLimiter(new PrismaRateLimiter(prisma, clock)),
      inject: [PRISMA_CLIENT, CLOCK],
    },
    {
      provide: VALIDATION_REPORTER,
      useFactory: (logger: Logger): IValidationReporter => new LogValidationReporter(logger),
      inject: [LOGGER],
    },
    {
      provide: PUBLICATION_REPORTER,
      useFactory: (logger: Logger): IPublicationReporter => new LogPublicationReporter(logger),
      inject: [LOGGER],
    },
    {
      provide: CREATE_DRAFT,
      useFactory: (
        transaction: IPoliciesTransaction,
        ids: IIdGenerator,
        clock: IClock,
      ): ICreateDraft => new CreateDraftUseCase({ transaction, ids, clock }),
      inject: [POLICIES_TRANSACTION, ID_GENERATOR, CLOCK],
    },
    {
      provide: GET_DRAFT,
      useFactory: (transaction: IPoliciesTransaction): IGetDraft =>
        new GetDraftUseCase({ transaction }),
      inject: [POLICIES_TRANSACTION],
    },
    {
      provide: UPDATE_DRAFT,
      useFactory: (
        transaction: IPoliciesTransaction,
        ids: IIdGenerator,
        clock: IClock,
      ): IUpdateDraft => new UpdateDraftUseCase({ transaction, ids, clock }),
      inject: [POLICIES_TRANSACTION, ID_GENERATOR, CLOCK],
    },
    {
      provide: DISCARD_DRAFT,
      useFactory: (transaction: IPoliciesTransaction, clock: IClock): IDiscardDraft =>
        new DiscardDraftUseCase({ transaction, clock }),
      inject: [POLICIES_TRANSACTION, CLOCK],
    },
    {
      provide: VALIDATE_DRAFT,
      useFactory: (
        transaction: IPoliciesTransaction,
        validator: IPolicyValidator,
        slots: IValidationSlots,
        rateLimiter: IValidationRateLimiter,
        reporter: IValidationReporter,
        clock: IClock,
      ): IValidateDraft =>
        new ValidateDraftUseCase({ transaction, validator, slots, rateLimiter, reporter, clock }),
      inject: [
        POLICIES_TRANSACTION,
        POLICY_VALIDATOR,
        VALIDATION_SLOTS,
        VALIDATION_RATE_LIMITER,
        VALIDATION_REPORTER,
        CLOCK,
      ],
    },
    {
      provide: PUBLISH_DRAFT,
      useFactory: (
        transaction: IPoliciesTransaction,
        reporter: IPublicationReporter,
        clock: IClock,
      ): IPublishDraft => new PublishDraftUseCase({ transaction, reporter, clock }),
      inject: [POLICIES_TRANSACTION, PUBLICATION_REPORTER, CLOCK],
    },
    {
      provide: GET_ACTIVE_POLICY,
      useFactory: (transaction: IPoliciesTransaction): IGetActivePolicy =>
        new GetActivePolicyUseCase({ transaction }),
      inject: [POLICIES_TRANSACTION],
    },
    {
      provide: LIST_POLICY_VERSIONS,
      useFactory: (transaction: IPoliciesTransaction): IListPolicyVersions =>
        new ListPolicyVersionsUseCase({ transaction }),
      inject: [POLICIES_TRANSACTION],
    },
    {
      provide: GET_POLICY_VERSION,
      useFactory: (transaction: IPoliciesTransaction): IGetPolicyVersion =>
        new GetPolicyVersionUseCase({ transaction }),
      inject: [POLICIES_TRANSACTION],
    },
    {
      provide: LIST_RULE_TEMPLATES,
      useFactory: (templates: IRuleTemplateRepository): IListRuleTemplates =>
        new ListRuleTemplatesUseCase({ templates }),
      inject: [RULE_TEMPLATE_REPOSITORY],
    },
  ],
})
export class PoliciesModule implements OnApplicationShutdown {
  readonly #validator: GrpcPolicyValidator;

  constructor(@Inject(POLICY_VALIDATOR) validator: GrpcPolicyValidator) {
    this.#validator = validator;
  }

  onApplicationShutdown(): void {
    this.#validator.close();
  }
}

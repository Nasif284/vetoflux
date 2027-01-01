import { Module } from "@nestjs/common";
import type { PrismaClient } from "../../generated/prisma/client.ts";
import { PRISMA_CLIENT } from "../../shared/infrastructure/prisma/prisma.module.ts";
import { SystemClock } from "../../shared/infrastructure/system/system-clock.ts";
import { UuidV7IdGenerator } from "../../shared/infrastructure/system/uuidv7-id-generator.ts";
import type { IRuleTemplateRepository } from "./application/ports/repositories/rule-template.repository.port.ts";
import type { IClock } from "./application/ports/services/clock.port.ts";
import type { IIdGenerator } from "./application/ports/services/id-generator.port.ts";
import type { IPoliciesTransaction } from "./application/ports/services/policies-transaction.port.ts";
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
  LIST_RULE_TEMPLATES,
  type IListRuleTemplates,
} from "./application/ports/use-cases/list-rule-templates.use-case.port.ts";
import {
  UPDATE_DRAFT,
  type IUpdateDraft,
} from "./application/ports/use-cases/update-draft.use-case.port.ts";
import { CreateDraftUseCase } from "./application/use-cases/create-draft.use-case.ts";
import { DiscardDraftUseCase } from "./application/use-cases/discard-draft.use-case.ts";
import { GetDraftUseCase } from "./application/use-cases/get-draft.use-case.ts";
import { ListRuleTemplatesUseCase } from "./application/use-cases/list-rule-templates.use-case.ts";
import { UpdateDraftUseCase } from "./application/use-cases/update-draft.use-case.ts";
import { PrismaRuleTemplateRepository } from "./infrastructure/repositories/prisma-rule-template.repository.ts";
import { PrismaPoliciesTransaction } from "./infrastructure/services/prisma/prisma-policies-transaction.ts";
import { PolicyDraftsController } from "./interface/http/controllers/policy-drafts.controller.ts";
import { RuleTemplatesController } from "./interface/http/controllers/rule-templates.controller.ts";

const CLOCK = Symbol("Clock");
const ID_GENERATOR = Symbol("IdGenerator");
const POLICIES_TRANSACTION = Symbol("PoliciesTransaction");
const RULE_TEMPLATE_REPOSITORY = Symbol("RuleTemplateRepository");

@Module({
  controllers: [PolicyDraftsController, RuleTemplatesController],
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
      provide: LIST_RULE_TEMPLATES,
      useFactory: (templates: IRuleTemplateRepository): IListRuleTemplates =>
        new ListRuleTemplatesUseCase({ templates }),
      inject: [RULE_TEMPLATE_REPOSITORY],
    },
  ],
})
export class PoliciesModule {}

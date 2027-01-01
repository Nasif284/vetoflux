import { Test, type TestingModule } from "@nestjs/testing";
import { describe, expect, it } from "vitest";
import { aConfig } from "../../../test/builders/config.builder.ts";
import { ConfigModule } from "../../shared/infrastructure/config/config.module.ts";
import { PrismaModule } from "../../shared/infrastructure/prisma/prisma.module.ts";
import { CREATE_DRAFT } from "./application/ports/use-cases/create-draft.use-case.port.ts";
import { DISCARD_DRAFT } from "./application/ports/use-cases/discard-draft.use-case.port.ts";
import { GET_DRAFT } from "./application/ports/use-cases/get-draft.use-case.port.ts";
import { LIST_RULE_TEMPLATES } from "./application/ports/use-cases/list-rule-templates.use-case.port.ts";
import { UPDATE_DRAFT } from "./application/ports/use-cases/update-draft.use-case.port.ts";
import { CreateDraftUseCase } from "./application/use-cases/create-draft.use-case.ts";
import { DiscardDraftUseCase } from "./application/use-cases/discard-draft.use-case.ts";
import { GetDraftUseCase } from "./application/use-cases/get-draft.use-case.ts";
import { ListRuleTemplatesUseCase } from "./application/use-cases/list-rule-templates.use-case.ts";
import { UpdateDraftUseCase } from "./application/use-cases/update-draft.use-case.ts";
import { PolicyDraftsController } from "./interface/http/controllers/policy-drafts.controller.ts";
import { RuleTemplatesController } from "./interface/http/controllers/rule-templates.controller.ts";
import { PoliciesModule } from "./policies.module.ts";

const USE_CASES = [
  ["CreateDraft", CREATE_DRAFT, CreateDraftUseCase],
  ["GetDraft", GET_DRAFT, GetDraftUseCase],
  ["UpdateDraft", UPDATE_DRAFT, UpdateDraftUseCase],
  ["DiscardDraft", DISCARD_DRAFT, DiscardDraftUseCase],
  ["ListRuleTemplates", LIST_RULE_TEMPLATES, ListRuleTemplatesUseCase],
] as const;

async function compile(): Promise<TestingModule> {
  return Test.createTestingModule({
    imports: [ConfigModule.forRoot(aConfig().build()), PrismaModule, PoliciesModule],
  }).compile();
}

describe("PoliciesModule", () => {
  it.each(USE_CASES)("provides %s", async (_name, token, useCase) => {
    const moduleRef = await compile();

    expect(moduleRef.get(token, { strict: false })).toBeInstanceOf(useCase);
    await moduleRef.close();
  });

  it("registers exactly these two controllers", () => {
    const controllers: unknown = Reflect.getMetadata("controllers", PoliciesModule);

    expect(controllers).toEqual([PolicyDraftsController, RuleTemplatesController]);
  });
});

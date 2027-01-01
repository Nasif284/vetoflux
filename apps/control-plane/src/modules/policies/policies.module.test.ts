import { Test, type TestingModule } from "@nestjs/testing";
import { createLogger } from "@vetoflux/logger";
import { describe, expect, it, vi } from "vitest";
import { aConfig } from "../../../test/builders/config.builder.ts";
import { ConfigModule } from "../../shared/infrastructure/config/config.module.ts";
import { LoggerModule } from "../../shared/infrastructure/logging/logger.module.ts";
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
import { GET_ACTIVE_POLICY } from "./application/ports/use-cases/get-active-policy.use-case.port.ts";
import { GetActivePolicyUseCase } from "./application/use-cases/get-active-policy.use-case.ts";
import { LIST_POLICY_VERSIONS } from "./application/ports/use-cases/list-policy-versions.use-case.port.ts";
import { ListPolicyVersionsUseCase } from "./application/use-cases/list-policy-versions.use-case.ts";
import { GET_POLICY_VERSION } from "./application/ports/use-cases/get-policy-version.use-case.port.ts";
import { GetPolicyVersionUseCase } from "./application/use-cases/get-policy-version.use-case.ts";
import { PUBLISH_DRAFT } from "./application/ports/use-cases/publish-draft.use-case.port.ts";
import { PublishDraftUseCase } from "./application/use-cases/publish-draft.use-case.ts";
import { PolicyVersionsController } from "./interface/http/controllers/policy-versions.controller.ts";
import { PolicyDraftsController } from "./interface/http/controllers/policy-drafts.controller.ts";
import { RuleTemplatesController } from "./interface/http/controllers/rule-templates.controller.ts";
import { PoliciesModule } from "./policies.module.ts";
import { VALIDATE_DRAFT } from "./application/ports/use-cases/validate-draft.use-case.port.ts";
import { ValidateDraftUseCase } from "./application/use-cases/validate-draft.use-case.ts";
import { GrpcPolicyValidator } from "./infrastructure/services/grpc/grpc-policy-validator.ts";

const USE_CASES = [
  ["CreateDraft", CREATE_DRAFT, CreateDraftUseCase],
  ["GetDraft", GET_DRAFT, GetDraftUseCase],
  ["UpdateDraft", UPDATE_DRAFT, UpdateDraftUseCase],
  ["DiscardDraft", DISCARD_DRAFT, DiscardDraftUseCase],
  ["ListRuleTemplates", LIST_RULE_TEMPLATES, ListRuleTemplatesUseCase],
  ["ValidateDraft", VALIDATE_DRAFT, ValidateDraftUseCase],
  ["GetActivePolicy", GET_ACTIVE_POLICY, GetActivePolicyUseCase],
  ["ListPolicyVersions", LIST_POLICY_VERSIONS, ListPolicyVersionsUseCase],
  ["GetPolicyVersion", GET_POLICY_VERSION, GetPolicyVersionUseCase],
  ["PublishDraft", PUBLISH_DRAFT, PublishDraftUseCase],
] as const;

async function compile(): Promise<TestingModule> {
  return Test.createTestingModule({
    imports: [
      LoggerModule.forRoot(createLogger({ service: "control-plane", level: "fatal" })),
      ConfigModule.forRoot(aConfig().build()),
      PrismaModule,
      PoliciesModule,
    ],
  }).compile();
}

describe("PoliciesModule", () => {
  it.each(USE_CASES)("provides %s", async (_name, token, useCase) => {
    const moduleRef = await compile();

    expect(moduleRef.get(token, { strict: false })).toBeInstanceOf(useCase);
    await moduleRef.close();
  });

  it("closes the connection to the policy engine when the module closes", async () => {
    const close = vi.spyOn(GrpcPolicyValidator.prototype, "close");
    try {
      const moduleRef = await compile();
      expect(close).not.toHaveBeenCalled();

      await moduleRef.close();

      expect(close).toHaveBeenCalledTimes(1);
    } finally {
      close.mockRestore();
    }
  });

  it("registers exactly these three controllers", () => {
    const controllers: unknown = Reflect.getMetadata("controllers", PoliciesModule);

    expect(controllers).toEqual([
      PolicyDraftsController,
      PolicyVersionsController,
      RuleTemplatesController,
    ]);
  });
});

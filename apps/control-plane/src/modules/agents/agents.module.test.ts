import { Test, type TestingModule } from "@nestjs/testing";
import { describe, expect, it } from "vitest";
import { aConfig } from "../../../test/builders/config.builder.ts";
import { ConfigModule } from "../../shared/infrastructure/config/config.module.ts";
import { PrismaModule } from "../../shared/infrastructure/prisma/prisma.module.ts";
import { ARCHIVE_AGENT } from "./application/ports/use-cases/archive-agent.use-case.port.ts";
import { CREATE_AGENT_KEY } from "./application/ports/use-cases/create-agent-key.use-case.port.ts";
import { CREATE_AGENT } from "./application/ports/use-cases/create-agent.use-case.port.ts";
import { GET_AGENT } from "./application/ports/use-cases/get-agent.use-case.port.ts";
import { LIST_AGENT_KEYS } from "./application/ports/use-cases/list-agent-keys.use-case.port.ts";
import { LIST_AGENTS } from "./application/ports/use-cases/list-agents.use-case.port.ts";
import { REMOVE_AGENT_GRANT } from "./application/ports/use-cases/remove-agent-grant.use-case.port.ts";
import { REVOKE_AGENT_KEY } from "./application/ports/use-cases/revoke-agent-key.use-case.port.ts";
import { SET_AGENT_GRANT } from "./application/ports/use-cases/set-agent-grant.use-case.port.ts";
import { UPDATE_AGENT } from "./application/ports/use-cases/update-agent.use-case.port.ts";
import { ArchiveAgentUseCase } from "./application/use-cases/archive-agent.use-case.ts";
import { CreateAgentKeyUseCase } from "./application/use-cases/create-agent-key.use-case.ts";
import { CreateAgentUseCase } from "./application/use-cases/create-agent.use-case.ts";
import { GetAgentUseCase } from "./application/use-cases/get-agent.use-case.ts";
import { ListAgentKeysUseCase } from "./application/use-cases/list-agent-keys.use-case.ts";
import { ListAgentsUseCase } from "./application/use-cases/list-agents.use-case.ts";
import { RemoveAgentGrantUseCase } from "./application/use-cases/remove-agent-grant.use-case.ts";
import { RevokeAgentKeyUseCase } from "./application/use-cases/revoke-agent-key.use-case.ts";
import { SetAgentGrantUseCase } from "./application/use-cases/set-agent-grant.use-case.ts";
import { UpdateAgentUseCase } from "./application/use-cases/update-agent.use-case.ts";
import { AgentGrantsController } from "./interface/http/controllers/agent-grants.controller.ts";
import { AgentKeysController } from "./interface/http/controllers/agent-keys.controller.ts";
import { AgentsController } from "./interface/http/controllers/agents.controller.ts";
import * as agentsIndex from "./index.ts";
import { AgentsModule } from "./agents.module.ts";

const USE_CASES = [
  ["CreateAgent", CREATE_AGENT, CreateAgentUseCase],
  ["ListAgents", LIST_AGENTS, ListAgentsUseCase],
  ["GetAgent", GET_AGENT, GetAgentUseCase],
  ["UpdateAgent", UPDATE_AGENT, UpdateAgentUseCase],
  ["ArchiveAgent", ARCHIVE_AGENT, ArchiveAgentUseCase],
  ["CreateAgentKey", CREATE_AGENT_KEY, CreateAgentKeyUseCase],
  ["ListAgentKeys", LIST_AGENT_KEYS, ListAgentKeysUseCase],
  ["RevokeAgentKey", REVOKE_AGENT_KEY, RevokeAgentKeyUseCase],
  ["SetAgentGrant", SET_AGENT_GRANT, SetAgentGrantUseCase],
  ["RemoveAgentGrant", REMOVE_AGENT_GRANT, RemoveAgentGrantUseCase],
] as const;

const CONTROLLERS = [AgentsController, AgentKeysController, AgentGrantsController] as const;

const SHARED_IMPORTS = [ConfigModule.forRoot(aConfig().build()), PrismaModule];

async function compile(): Promise<TestingModule> {
  return Test.createTestingModule({ imports: [...SHARED_IMPORTS, AgentsModule] }).compile();
}

describe("AgentsModule", () => {
  it.each(USE_CASES)("provides %s", async (_name, token, useCase) => {
    const moduleRef = await compile();

    expect(moduleRef.get(token, { strict: false })).toBeInstanceOf(useCase);
    await moduleRef.close();
  });

  it.each(CONTROLLERS.map((controller) => [controller.name, controller] as const))(
    "provides the %s",
    async (_name, controller) => {
      const moduleRef = await compile();

      expect(moduleRef.get(controller, { strict: false })).toBeInstanceOf(controller);
      await moduleRef.close();
    },
  );

  it("registers exactly these three controllers", () => {
    const controllers: unknown = Reflect.getMetadata("controllers", AgentsModule);

    expect(controllers).toEqual([...CONTROLLERS]);
  });

  it("imports no other module", () => {
    const imports: unknown = Reflect.getMetadata("imports", AgentsModule);

    expect(imports ?? []).toEqual([]);
  });

  it("index.ts exports the module", () => {
    expect(agentsIndex.AgentsModule).toBe(AgentsModule);
  });

  it("index.ts exports every use case token and no use case class", () => {
    const exported: Record<string, unknown> = { ...agentsIndex };
    for (const [, token, useCase] of USE_CASES) {
      expect(Object.values(exported)).toContain(token);
      expect(exported).not.toHaveProperty(useCase.name);
    }
  });
});

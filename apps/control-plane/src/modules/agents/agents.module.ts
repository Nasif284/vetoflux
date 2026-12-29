import { Module } from "@nestjs/common";
import type { PrismaClient } from "../../generated/prisma/client.ts";
import { CONFIG } from "../../shared/infrastructure/config/config.module.ts";
import {
  keyBytes,
  type ControlPlaneConfig,
} from "../../shared/infrastructure/config/control-plane-config.ts";
import { PRISMA_CLIENT } from "../../shared/infrastructure/prisma/prisma.module.ts";
import { SystemClock } from "../../shared/infrastructure/system/system-clock.ts";
import { UuidV7IdGenerator } from "../../shared/infrastructure/system/uuidv7-id-generator.ts";
import type { IAgentKeyHasher } from "./application/ports/services/agent-key-hasher.port.ts";
import type { IAgentKeySecretGenerator } from "./application/ports/services/agent-key-secret-generator.port.ts";
import type { IAgentsTransaction } from "./application/ports/services/agents-transaction.port.ts";
import type { IClock } from "./application/ports/services/clock.port.ts";
import type { IIdGenerator } from "./application/ports/services/id-generator.port.ts";
import {
  ARCHIVE_AGENT,
  type IArchiveAgent,
} from "./application/ports/use-cases/archive-agent.use-case.port.ts";
import {
  CREATE_AGENT_KEY,
  type ICreateAgentKey,
} from "./application/ports/use-cases/create-agent-key.use-case.port.ts";
import {
  CREATE_AGENT,
  type ICreateAgent,
} from "./application/ports/use-cases/create-agent.use-case.port.ts";
import {
  GET_AGENT,
  type IGetAgent,
} from "./application/ports/use-cases/get-agent.use-case.port.ts";
import {
  LIST_AGENT_KEYS,
  type IListAgentKeys,
} from "./application/ports/use-cases/list-agent-keys.use-case.port.ts";
import {
  LIST_AGENTS,
  type IListAgents,
} from "./application/ports/use-cases/list-agents.use-case.port.ts";
import {
  REMOVE_AGENT_GRANT,
  type IRemoveAgentGrant,
} from "./application/ports/use-cases/remove-agent-grant.use-case.port.ts";
import {
  REVOKE_AGENT_KEY,
  type IRevokeAgentKey,
} from "./application/ports/use-cases/revoke-agent-key.use-case.port.ts";
import {
  SET_AGENT_GRANT,
  type ISetAgentGrant,
} from "./application/ports/use-cases/set-agent-grant.use-case.port.ts";
import {
  UPDATE_AGENT,
  type IUpdateAgent,
} from "./application/ports/use-cases/update-agent.use-case.port.ts";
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
import { HmacAgentKeyHasher } from "./infrastructure/services/crypto/hmac-agent-key-hasher.ts";
import { RandomAgentKeySecretGenerator } from "./infrastructure/services/crypto/random-agent-key-secret-generator.ts";
import { PrismaAgentsTransaction } from "./infrastructure/services/prisma/prisma-agents-transaction.ts";
import { AgentGrantsController } from "./interface/http/controllers/agent-grants.controller.ts";
import { AgentKeysController } from "./interface/http/controllers/agent-keys.controller.ts";
import { AgentsController } from "./interface/http/controllers/agents.controller.ts";

const CLOCK = Symbol("Clock");
const ID_GENERATOR = Symbol("IdGenerator");
const AGENTS_TRANSACTION = Symbol("AgentsTransaction");
const AGENT_KEY_SECRET_GENERATOR = Symbol("AgentKeySecretGenerator");
const AGENT_KEY_HASHER = Symbol("AgentKeyHasher");

@Module({
  controllers: [AgentsController, AgentKeysController, AgentGrantsController],
  providers: [
    { provide: CLOCK, useFactory: (): IClock => new SystemClock() },
    { provide: ID_GENERATOR, useFactory: (): IIdGenerator => new UuidV7IdGenerator() },
    {
      provide: AGENT_KEY_SECRET_GENERATOR,
      useFactory: (): IAgentKeySecretGenerator => new RandomAgentKeySecretGenerator(),
    },
    {
      provide: AGENT_KEY_HASHER,
      // Security: S1 must hash with the same pepper, so it comes only from config, never a default.
      useFactory: (config: ControlPlaneConfig): IAgentKeyHasher =>
        new HmacAgentKeyHasher(keyBytes(config, "AGENT_KEY_HASH_KEY")),
      inject: [CONFIG],
    },
    {
      provide: AGENTS_TRANSACTION,
      useFactory: (prisma: PrismaClient, ids: IIdGenerator): IAgentsTransaction =>
        new PrismaAgentsTransaction(prisma, { newId: () => ids.newId() }),
      inject: [PRISMA_CLIENT, ID_GENERATOR],
    },
    {
      provide: CREATE_AGENT,
      useFactory: (
        transaction: IAgentsTransaction,
        ids: IIdGenerator,
        clock: IClock,
      ): ICreateAgent => new CreateAgentUseCase({ transaction, ids, clock }),
      inject: [AGENTS_TRANSACTION, ID_GENERATOR, CLOCK],
    },
    {
      provide: LIST_AGENTS,
      useFactory: (transaction: IAgentsTransaction): IListAgents =>
        new ListAgentsUseCase({ transaction }),
      inject: [AGENTS_TRANSACTION],
    },
    {
      provide: GET_AGENT,
      useFactory: (transaction: IAgentsTransaction): IGetAgent =>
        new GetAgentUseCase({ transaction }),
      inject: [AGENTS_TRANSACTION],
    },
    {
      provide: UPDATE_AGENT,
      useFactory: (transaction: IAgentsTransaction, clock: IClock): IUpdateAgent =>
        new UpdateAgentUseCase({ transaction, clock }),
      inject: [AGENTS_TRANSACTION, CLOCK],
    },
    {
      provide: ARCHIVE_AGENT,
      useFactory: (transaction: IAgentsTransaction, clock: IClock): IArchiveAgent =>
        new ArchiveAgentUseCase({ transaction, clock }),
      inject: [AGENTS_TRANSACTION, CLOCK],
    },
    {
      provide: CREATE_AGENT_KEY,
      useFactory: (
        transaction: IAgentsTransaction,
        generator: IAgentKeySecretGenerator,
        hasher: IAgentKeyHasher,
        ids: IIdGenerator,
        clock: IClock,
      ): ICreateAgentKey =>
        new CreateAgentKeyUseCase({ transaction, generator, hasher, ids, clock }),
      inject: [
        AGENTS_TRANSACTION,
        AGENT_KEY_SECRET_GENERATOR,
        AGENT_KEY_HASHER,
        ID_GENERATOR,
        CLOCK,
      ],
    },
    {
      provide: LIST_AGENT_KEYS,
      useFactory: (transaction: IAgentsTransaction, clock: IClock): IListAgentKeys =>
        new ListAgentKeysUseCase({ transaction, clock }),
      inject: [AGENTS_TRANSACTION, CLOCK],
    },
    {
      provide: REVOKE_AGENT_KEY,
      useFactory: (transaction: IAgentsTransaction, clock: IClock): IRevokeAgentKey =>
        new RevokeAgentKeyUseCase({ transaction, clock }),
      inject: [AGENTS_TRANSACTION, CLOCK],
    },
    {
      provide: SET_AGENT_GRANT,
      useFactory: (
        transaction: IAgentsTransaction,
        ids: IIdGenerator,
        clock: IClock,
      ): ISetAgentGrant => new SetAgentGrantUseCase({ transaction, ids, clock }),
      inject: [AGENTS_TRANSACTION, ID_GENERATOR, CLOCK],
    },
    {
      provide: REMOVE_AGENT_GRANT,
      useFactory: (transaction: IAgentsTransaction, clock: IClock): IRemoveAgentGrant =>
        new RemoveAgentGrantUseCase({ transaction, clock }),
      inject: [AGENTS_TRANSACTION, CLOCK],
    },
  ],
})
export class AgentsModule {}

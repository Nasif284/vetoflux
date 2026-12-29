import { Module } from "@nestjs/common";
import { LocalKeyEncryptionKey, type IKeyEncryptionKey } from "@vetoflux/crypto";
import type { PrismaClient } from "../../generated/prisma/client.ts";
import { CONFIG } from "../../shared/infrastructure/config/config.module.ts";
import {
  keyBytes,
  type ControlPlaneConfig,
} from "../../shared/infrastructure/config/control-plane-config.ts";
import { PRISMA_CLIENT } from "../../shared/infrastructure/prisma/prisma.module.ts";
import { PrismaRateLimiter } from "../../shared/infrastructure/prisma/prisma-rate-limiter.ts";
import { SystemClock } from "../../shared/infrastructure/system/system-clock.ts";
import { UuidV7IdGenerator } from "../../shared/infrastructure/system/uuidv7-id-generator.ts";
import type { IClock } from "./application/ports/services/clock.port.ts";
import type { IConnectionRateLimiter } from "./application/ports/services/connection-rate-limiter.port.ts";
import type { IConnectionSlots } from "./application/ports/services/connection-slots.port.ts";
import type { ICredentialOpener } from "./application/ports/services/credential-opener.port.ts";
import type { ICredentialSealer } from "./application/ports/services/credential-sealer.port.ts";
import type { IIdGenerator } from "./application/ports/services/id-generator.port.ts";
import type { IToolFingerprinter } from "./application/ports/services/tool-fingerprinter.port.ts";
import type { IToolsTransaction } from "./application/ports/services/tools-transaction.port.ts";
import type { IUpstreamMcpClient } from "./application/ports/services/upstream-mcp-client.port.ts";
import type { IUpstreamsTransaction } from "./application/ports/services/upstreams-transaction.port.ts";
import {
  ADD_UPSTREAM,
  type IAddUpstream,
} from "./application/ports/use-cases/add-upstream.use-case.port.ts";
import {
  ARCHIVE_UPSTREAM,
  type IArchiveUpstream,
} from "./application/ports/use-cases/archive-upstream.use-case.port.ts";
import {
  GET_UPSTREAM,
  type IGetUpstream,
} from "./application/ports/use-cases/get-upstream.use-case.port.ts";
import {
  LIST_UPSTREAMS,
  type IListUpstreams,
} from "./application/ports/use-cases/list-upstreams.use-case.port.ts";
import {
  ROTATE_UPSTREAM_CREDENTIAL,
  type IRotateUpstreamCredential,
} from "./application/ports/use-cases/rotate-upstream-credential.use-case.port.ts";
import {
  APPROVE_TOOL_FINGERPRINT,
  type IApproveToolFingerprint,
} from "./application/ports/use-cases/tools/approve-tool-fingerprint.use-case.port.ts";
import {
  LIST_TOOL_FINGERPRINTS,
  type IListToolFingerprints,
} from "./application/ports/use-cases/tools/list-tool-fingerprints.use-case.port.ts";
import {
  REJECT_TOOL_FINGERPRINT,
  type IRejectToolFingerprint,
} from "./application/ports/use-cases/tools/reject-tool-fingerprint.use-case.port.ts";
import {
  GET_TOOL,
  type IGetTool,
} from "./application/ports/use-cases/tools/get-tool.use-case.port.ts";
import {
  LIST_TOOLS,
  type IListTools,
} from "./application/ports/use-cases/tools/list-tools.use-case.port.ts";
import {
  SYNC_UPSTREAM_TOOLS,
  type ISyncUpstreamTools,
} from "./application/ports/use-cases/tools/sync-upstream-tools.use-case.port.ts";
import {
  TEST_UPSTREAM_CONNECTION,
  type ITestUpstreamConnection,
} from "./application/ports/use-cases/tools/test-upstream-connection.use-case.port.ts";
import {
  UPDATE_TOOL,
  type IUpdateTool,
} from "./application/ports/use-cases/tools/update-tool.use-case.port.ts";
import {
  UPDATE_UPSTREAM,
  type IUpdateUpstream,
} from "./application/ports/use-cases/update-upstream.use-case.port.ts";
import { AddUpstreamUseCase } from "./application/use-cases/add-upstream.use-case.ts";
import { ArchiveUpstreamUseCase } from "./application/use-cases/archive-upstream.use-case.ts";
import { GetUpstreamUseCase } from "./application/use-cases/get-upstream.use-case.ts";
import { ListUpstreamsUseCase } from "./application/use-cases/list-upstreams.use-case.ts";
import { RotateUpstreamCredentialUseCase } from "./application/use-cases/rotate-upstream-credential.use-case.ts";
import { ApproveToolFingerprintUseCase } from "./application/use-cases/tools/approve-tool-fingerprint.use-case.ts";
import { ListToolFingerprintsUseCase } from "./application/use-cases/tools/list-tool-fingerprints.use-case.ts";
import { RejectToolFingerprintUseCase } from "./application/use-cases/tools/reject-tool-fingerprint.use-case.ts";
import { GetToolUseCase } from "./application/use-cases/tools/get-tool.use-case.ts";
import { ListToolsUseCase } from "./application/use-cases/tools/list-tools.use-case.ts";
import { SyncUpstreamToolsUseCase } from "./application/use-cases/tools/sync-upstream-tools.use-case.ts";
import { TestUpstreamConnectionUseCase } from "./application/use-cases/tools/test-upstream-connection.use-case.ts";
import { UpdateToolUseCase } from "./application/use-cases/tools/update-tool.use-case.ts";
import { UpdateUpstreamUseCase } from "./application/use-cases/update-upstream.use-case.ts";
import { isPublicAddress } from "./domain/services/address-classifier.ts";
import { EnvelopeCredentialOpener } from "./infrastructure/services/crypto/envelope-credential-opener.ts";
import { EnvelopeCredentialSealer } from "./infrastructure/services/crypto/envelope-credential-sealer.ts";
import { Sha256ToolFingerprinter } from "./infrastructure/services/crypto/sha256-tool-fingerprinter.ts";
import { resolveWithDns } from "./infrastructure/services/http/dns-resolver.ts";
import {
  GuardedHttpsTransport,
  type IGuardedHttpsTransportDeps,
} from "./infrastructure/services/http/guarded-https-transport.ts";
import {
  InProcessConnectionSlots,
  type IConnectionSlotLimits,
} from "./infrastructure/services/in-process-connection-slots.ts";
import {
  HttpMcpClient,
  type IMcpClientLimits,
} from "./infrastructure/services/mcp/http-mcp-client.ts";
import { PrismaConnectionRateLimiter } from "./infrastructure/services/prisma/prisma-connection-rate-limiter.ts";
import { PrismaToolsTransaction } from "./infrastructure/services/prisma/prisma-tools-transaction.ts";
import { PrismaUpstreamsTransaction } from "./infrastructure/services/prisma/prisma-upstreams-transaction.ts";
import { ToolFingerprintsController } from "./interface/http/controllers/tool-fingerprints.controller.ts";
import { ToolsController } from "./interface/http/controllers/tools.controller.ts";
import { UpstreamConnectionsController } from "./interface/http/controllers/upstream-connections.controller.ts";
import { UpstreamCredentialsController } from "./interface/http/controllers/upstream-credentials.controller.ts";
import { UpstreamsController } from "./interface/http/controllers/upstreams.controller.ts";

/** `IGuardedHttpsTransportDeps`: how a test or a sync may reach an upstream. */
export const UPSTREAM_TRANSPORT_SETTINGS = Symbol("UpstreamTransportSettings");
/** `IMcpClientLimits`: how much of an upstream's answer a test or a sync reads. */
export const MCP_CLIENT_LIMITS = Symbol("McpClientLimits");

const CLOCK = Symbol("Clock");
const ID_GENERATOR = Symbol("IdGenerator");
const CREDENTIAL_SEALER = Symbol("CredentialSealer");
const UPSTREAMS_TRANSACTION = Symbol("UpstreamsTransaction");
const KEY_ENCRYPTION_KEY = Symbol("KeyEncryptionKey");
const CREDENTIAL_OPENER = Symbol("CredentialOpener");
const TOOL_FINGERPRINTER = Symbol("ToolFingerprinter");
const TOOLS_TRANSACTION = Symbol("ToolsTransaction");
const CONNECTION_SLOTS = Symbol("ConnectionSlots");
const CONNECTION_RATE_LIMITER = Symbol("ConnectionRateLimiter");
const UPSTREAM_MCP_CLIENT = Symbol("UpstreamMcpClient");

const MEBIBYTE = 1024 * 1024;

// Security: only public addresses, checked on the addresses the socket then connects to.
const TRANSPORT_SETTINGS: IGuardedHttpsTransportDeps = {
  resolveHost: resolveWithDns,
  isAllowedAddress: isPublicAddress,
  limits: { connectMs: 5_000, operationMs: 15_000, maxResponseBytes: 2 * MEBIBYTE },
};

// Security: each call can hold a database connection and megabytes of an upstream's answer.
const SLOT_LIMITS: IConnectionSlotLimits = { perWorkspace: 1, perUser: 2, total: 8 };

const CLIENT_LIMITS: IMcpClientLimits = {
  maxEventBytes: MEBIBYTE,
  maxPages: 20,
  maxTools: 1000,
  maxCursorLength: 1024,
  maxServerRequests: 20,
  endSessionMs: 1_000,
};

@Module({
  controllers: [
    UpstreamsController,
    UpstreamCredentialsController,
    UpstreamConnectionsController,
    ToolsController,
    ToolFingerprintsController,
  ],
  providers: [
    { provide: CLOCK, useFactory: (): IClock => new SystemClock() },
    { provide: ID_GENERATOR, useFactory: (): IIdGenerator => new UuidV7IdGenerator() },
    {
      provide: KEY_ENCRYPTION_KEY,
      // Security: the local KEK stands in for KMS; its id starts with `local-` on every row.
      useFactory: (config: ControlPlaneConfig): IKeyEncryptionKey =>
        new LocalKeyEncryptionKey(config.LOCAL_KMS_KEY_ID, keyBytes(config, "LOCAL_KMS_KEY")),
      inject: [CONFIG],
    },
    {
      provide: CREDENTIAL_SEALER,
      useFactory: (kek: IKeyEncryptionKey): ICredentialSealer => new EnvelopeCredentialSealer(kek),
      inject: [KEY_ENCRYPTION_KEY],
    },
    {
      provide: CREDENTIAL_OPENER,
      useFactory: (kek: IKeyEncryptionKey): ICredentialOpener => new EnvelopeCredentialOpener(kek),
      inject: [KEY_ENCRYPTION_KEY],
    },
    {
      provide: TOOL_FINGERPRINTER,
      useFactory: (): IToolFingerprinter => new Sha256ToolFingerprinter(),
    },
    { provide: UPSTREAM_TRANSPORT_SETTINGS, useValue: TRANSPORT_SETTINGS },
    { provide: MCP_CLIENT_LIMITS, useValue: CLIENT_LIMITS },
    {
      provide: UPSTREAM_MCP_CLIENT,
      useFactory: (
        settings: IGuardedHttpsTransportDeps,
        limits: IMcpClientLimits,
      ): IUpstreamMcpClient =>
        new HttpMcpClient({ transport: new GuardedHttpsTransport(settings), limits }),
      inject: [UPSTREAM_TRANSPORT_SETTINGS, MCP_CLIENT_LIMITS],
    },
    {
      provide: CONNECTION_SLOTS,
      useFactory: (): IConnectionSlots => new InProcessConnectionSlots(SLOT_LIMITS),
    },
    {
      provide: CONNECTION_RATE_LIMITER,
      useFactory: (prisma: PrismaClient, clock: IClock): IConnectionRateLimiter =>
        new PrismaConnectionRateLimiter(new PrismaRateLimiter(prisma, clock)),
      inject: [PRISMA_CLIENT, CLOCK],
    },
    {
      provide: TOOLS_TRANSACTION,
      useFactory: (prisma: PrismaClient, ids: IIdGenerator): IToolsTransaction =>
        new PrismaToolsTransaction(prisma, { newId: () => ids.newId() }),
      inject: [PRISMA_CLIENT, ID_GENERATOR],
    },
    {
      provide: UPSTREAMS_TRANSACTION,
      useFactory: (prisma: PrismaClient, ids: IIdGenerator): IUpstreamsTransaction =>
        new PrismaUpstreamsTransaction(prisma, { newId: () => ids.newId() }),
      inject: [PRISMA_CLIENT, ID_GENERATOR],
    },
    {
      provide: ADD_UPSTREAM,
      useFactory: (
        transaction: IUpstreamsTransaction,
        sealer: ICredentialSealer,
        ids: IIdGenerator,
        clock: IClock,
      ): IAddUpstream => new AddUpstreamUseCase({ transaction, sealer, ids, clock }),
      inject: [UPSTREAMS_TRANSACTION, CREDENTIAL_SEALER, ID_GENERATOR, CLOCK],
    },
    {
      provide: LIST_UPSTREAMS,
      useFactory: (transaction: IUpstreamsTransaction): IListUpstreams =>
        new ListUpstreamsUseCase({ transaction }),
      inject: [UPSTREAMS_TRANSACTION],
    },
    {
      provide: GET_UPSTREAM,
      useFactory: (transaction: IUpstreamsTransaction): IGetUpstream =>
        new GetUpstreamUseCase({ transaction }),
      inject: [UPSTREAMS_TRANSACTION],
    },
    {
      provide: UPDATE_UPSTREAM,
      useFactory: (
        transaction: IUpstreamsTransaction,
        sealer: ICredentialSealer,
        clock: IClock,
      ): IUpdateUpstream => new UpdateUpstreamUseCase({ transaction, sealer, clock }),
      inject: [UPSTREAMS_TRANSACTION, CREDENTIAL_SEALER, CLOCK],
    },
    {
      provide: ARCHIVE_UPSTREAM,
      useFactory: (transaction: IUpstreamsTransaction, clock: IClock): IArchiveUpstream =>
        new ArchiveUpstreamUseCase({ transaction, clock }),
      inject: [UPSTREAMS_TRANSACTION, CLOCK],
    },
    {
      provide: ROTATE_UPSTREAM_CREDENTIAL,
      useFactory: (
        transaction: IUpstreamsTransaction,
        sealer: ICredentialSealer,
        clock: IClock,
      ): IRotateUpstreamCredential =>
        new RotateUpstreamCredentialUseCase({ transaction, sealer, clock }),
      inject: [UPSTREAMS_TRANSACTION, CREDENTIAL_SEALER, CLOCK],
    },
    {
      provide: TEST_UPSTREAM_CONNECTION,
      useFactory: (
        slots: IConnectionSlots,
        rateLimiter: IConnectionRateLimiter,
        client: IUpstreamMcpClient,
      ): ITestUpstreamConnection =>
        new TestUpstreamConnectionUseCase({ slots, rateLimiter, client }),
      inject: [CONNECTION_SLOTS, CONNECTION_RATE_LIMITER, UPSTREAM_MCP_CLIENT],
    },
    {
      provide: SYNC_UPSTREAM_TOOLS,
      useFactory: (
        transaction: IToolsTransaction,
        slots: IConnectionSlots,
        rateLimiter: IConnectionRateLimiter,
        opener: ICredentialOpener,
        client: IUpstreamMcpClient,
        fingerprinter: IToolFingerprinter,
        ids: IIdGenerator,
        clock: IClock,
      ): ISyncUpstreamTools =>
        new SyncUpstreamToolsUseCase({
          transaction,
          slots,
          rateLimiter,
          opener,
          client,
          fingerprinter,
          ids,
          clock,
        }),
      inject: [
        TOOLS_TRANSACTION,
        CONNECTION_SLOTS,
        CONNECTION_RATE_LIMITER,
        CREDENTIAL_OPENER,
        UPSTREAM_MCP_CLIENT,
        TOOL_FINGERPRINTER,
        ID_GENERATOR,
        CLOCK,
      ],
    },
    {
      provide: LIST_TOOLS,
      useFactory: (transaction: IToolsTransaction): IListTools =>
        new ListToolsUseCase({ transaction }),
      inject: [TOOLS_TRANSACTION],
    },
    {
      provide: GET_TOOL,
      useFactory: (transaction: IToolsTransaction): IGetTool => new GetToolUseCase({ transaction }),
      inject: [TOOLS_TRANSACTION],
    },
    {
      provide: UPDATE_TOOL,
      useFactory: (transaction: IToolsTransaction, clock: IClock): IUpdateTool =>
        new UpdateToolUseCase({ transaction, clock }),
      inject: [TOOLS_TRANSACTION, CLOCK],
    },
    {
      provide: LIST_TOOL_FINGERPRINTS,
      useFactory: (transaction: IToolsTransaction): IListToolFingerprints =>
        new ListToolFingerprintsUseCase({ transaction }),
      inject: [TOOLS_TRANSACTION],
    },
    {
      provide: APPROVE_TOOL_FINGERPRINT,
      useFactory: (transaction: IToolsTransaction, clock: IClock): IApproveToolFingerprint =>
        new ApproveToolFingerprintUseCase({ transaction, clock }),
      inject: [TOOLS_TRANSACTION, CLOCK],
    },
    {
      provide: REJECT_TOOL_FINGERPRINT,
      useFactory: (transaction: IToolsTransaction, clock: IClock): IRejectToolFingerprint =>
        new RejectToolFingerprintUseCase({ transaction, clock }),
      inject: [TOOLS_TRANSACTION, CLOCK],
    },
  ],
})
export class UpstreamsModule {}

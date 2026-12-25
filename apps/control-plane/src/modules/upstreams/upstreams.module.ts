import { Module } from "@nestjs/common";
import { LocalKeyEncryptionKey, type KeyEncryptionKey } from "@vetoflux/crypto";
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
import type { Clock } from "./application/ports/services/clock.port.ts";
import type { ConnectionRateLimiter } from "./application/ports/services/connection-rate-limiter.port.ts";
import type { ConnectionSlots } from "./application/ports/services/connection-slots.port.ts";
import type { CredentialOpener } from "./application/ports/services/credential-opener.port.ts";
import type { CredentialSealer } from "./application/ports/services/credential-sealer.port.ts";
import type { IdGenerator } from "./application/ports/services/id-generator.port.ts";
import type { ToolFingerprinter } from "./application/ports/services/tool-fingerprinter.port.ts";
import type { ToolsTransaction } from "./application/ports/services/tools-transaction.port.ts";
import type { UpstreamMcpClient } from "./application/ports/services/upstream-mcp-client.port.ts";
import type { UpstreamsTransaction } from "./application/ports/services/upstreams-transaction.port.ts";
import {
  ADD_UPSTREAM,
  type AddUpstream,
} from "./application/ports/use-cases/add-upstream.use-case.port.ts";
import {
  ARCHIVE_UPSTREAM,
  type ArchiveUpstream,
} from "./application/ports/use-cases/archive-upstream.use-case.port.ts";
import {
  GET_UPSTREAM,
  type GetUpstream,
} from "./application/ports/use-cases/get-upstream.use-case.port.ts";
import {
  LIST_UPSTREAMS,
  type ListUpstreams,
} from "./application/ports/use-cases/list-upstreams.use-case.port.ts";
import {
  ROTATE_UPSTREAM_CREDENTIAL,
  type RotateUpstreamCredential,
} from "./application/ports/use-cases/rotate-upstream-credential.use-case.port.ts";
import {
  APPROVE_TOOL_FINGERPRINT,
  type ApproveToolFingerprint,
} from "./application/ports/use-cases/tools/approve-tool-fingerprint.use-case.port.ts";
import {
  LIST_TOOL_FINGERPRINTS,
  type ListToolFingerprints,
} from "./application/ports/use-cases/tools/list-tool-fingerprints.use-case.port.ts";
import {
  REJECT_TOOL_FINGERPRINT,
  type RejectToolFingerprint,
} from "./application/ports/use-cases/tools/reject-tool-fingerprint.use-case.port.ts";
import {
  GET_TOOL,
  type GetTool,
} from "./application/ports/use-cases/tools/get-tool.use-case.port.ts";
import {
  LIST_TOOLS,
  type ListTools,
} from "./application/ports/use-cases/tools/list-tools.use-case.port.ts";
import {
  SYNC_UPSTREAM_TOOLS,
  type SyncUpstreamTools,
} from "./application/ports/use-cases/tools/sync-upstream-tools.use-case.port.ts";
import {
  TEST_UPSTREAM_CONNECTION,
  type TestUpstreamConnection,
} from "./application/ports/use-cases/tools/test-upstream-connection.use-case.port.ts";
import {
  UPDATE_TOOL,
  type UpdateTool,
} from "./application/ports/use-cases/tools/update-tool.use-case.port.ts";
import {
  UPDATE_UPSTREAM,
  type UpdateUpstream,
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
  type GuardedHttpsTransportDeps,
} from "./infrastructure/services/http/guarded-https-transport.ts";
import {
  InProcessConnectionSlots,
  type ConnectionSlotLimits,
} from "./infrastructure/services/in-process-connection-slots.ts";
import {
  HttpMcpClient,
  type McpClientLimits,
} from "./infrastructure/services/mcp/http-mcp-client.ts";
import { PrismaConnectionRateLimiter } from "./infrastructure/services/prisma/prisma-connection-rate-limiter.ts";
import { PrismaToolsTransaction } from "./infrastructure/services/prisma/prisma-tools-transaction.ts";
import { PrismaUpstreamsTransaction } from "./infrastructure/services/prisma/prisma-upstreams-transaction.ts";
import { ToolFingerprintsController } from "./interface/http/controllers/tool-fingerprints.controller.ts";
import { ToolsController } from "./interface/http/controllers/tools.controller.ts";
import { UpstreamConnectionsController } from "./interface/http/controllers/upstream-connections.controller.ts";
import { UpstreamCredentialsController } from "./interface/http/controllers/upstream-credentials.controller.ts";
import { UpstreamsController } from "./interface/http/controllers/upstreams.controller.ts";

/** `GuardedHttpsTransportDeps`: how a test or a sync may reach an upstream. */
export const UPSTREAM_TRANSPORT_SETTINGS = Symbol("UpstreamTransportSettings");
/** `McpClientLimits`: how much of an upstream's answer a test or a sync reads. */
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
const TRANSPORT_SETTINGS: GuardedHttpsTransportDeps = {
  resolveHost: resolveWithDns,
  isAllowedAddress: isPublicAddress,
  limits: { connectMs: 5_000, operationMs: 15_000, maxResponseBytes: 2 * MEBIBYTE },
};

// Security: each call can hold a database connection and megabytes of an upstream's answer.
const SLOT_LIMITS: ConnectionSlotLimits = { perWorkspace: 1, perUser: 2, total: 8 };

const CLIENT_LIMITS: McpClientLimits = {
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
    { provide: CLOCK, useFactory: (): Clock => new SystemClock() },
    { provide: ID_GENERATOR, useFactory: (): IdGenerator => new UuidV7IdGenerator() },
    {
      provide: KEY_ENCRYPTION_KEY,
      // Security: the local KEK stands in for KMS; its id starts with `local-` on every row.
      useFactory: (config: ControlPlaneConfig): KeyEncryptionKey =>
        new LocalKeyEncryptionKey(config.LOCAL_KMS_KEY_ID, keyBytes(config, "LOCAL_KMS_KEY")),
      inject: [CONFIG],
    },
    {
      provide: CREDENTIAL_SEALER,
      useFactory: (kek: KeyEncryptionKey): CredentialSealer => new EnvelopeCredentialSealer(kek),
      inject: [KEY_ENCRYPTION_KEY],
    },
    {
      provide: CREDENTIAL_OPENER,
      useFactory: (kek: KeyEncryptionKey): CredentialOpener => new EnvelopeCredentialOpener(kek),
      inject: [KEY_ENCRYPTION_KEY],
    },
    {
      provide: TOOL_FINGERPRINTER,
      useFactory: (): ToolFingerprinter => new Sha256ToolFingerprinter(),
    },
    { provide: UPSTREAM_TRANSPORT_SETTINGS, useValue: TRANSPORT_SETTINGS },
    { provide: MCP_CLIENT_LIMITS, useValue: CLIENT_LIMITS },
    {
      provide: UPSTREAM_MCP_CLIENT,
      useFactory: (
        settings: GuardedHttpsTransportDeps,
        limits: McpClientLimits,
      ): UpstreamMcpClient =>
        new HttpMcpClient({ transport: new GuardedHttpsTransport(settings), limits }),
      inject: [UPSTREAM_TRANSPORT_SETTINGS, MCP_CLIENT_LIMITS],
    },
    {
      provide: CONNECTION_SLOTS,
      useFactory: (): ConnectionSlots => new InProcessConnectionSlots(SLOT_LIMITS),
    },
    {
      provide: CONNECTION_RATE_LIMITER,
      useFactory: (prisma: PrismaClient, clock: Clock): ConnectionRateLimiter =>
        new PrismaConnectionRateLimiter(new PrismaRateLimiter(prisma, clock)),
      inject: [PRISMA_CLIENT, CLOCK],
    },
    {
      provide: TOOLS_TRANSACTION,
      useFactory: (prisma: PrismaClient, ids: IdGenerator): ToolsTransaction =>
        new PrismaToolsTransaction(prisma, { newId: () => ids.newId() }),
      inject: [PRISMA_CLIENT, ID_GENERATOR],
    },
    {
      provide: UPSTREAMS_TRANSACTION,
      useFactory: (prisma: PrismaClient, ids: IdGenerator): UpstreamsTransaction =>
        new PrismaUpstreamsTransaction(prisma, { newId: () => ids.newId() }),
      inject: [PRISMA_CLIENT, ID_GENERATOR],
    },
    {
      provide: ADD_UPSTREAM,
      useFactory: (
        transaction: UpstreamsTransaction,
        sealer: CredentialSealer,
        ids: IdGenerator,
        clock: Clock,
      ): AddUpstream => new AddUpstreamUseCase({ transaction, sealer, ids, clock }),
      inject: [UPSTREAMS_TRANSACTION, CREDENTIAL_SEALER, ID_GENERATOR, CLOCK],
    },
    {
      provide: LIST_UPSTREAMS,
      useFactory: (transaction: UpstreamsTransaction): ListUpstreams =>
        new ListUpstreamsUseCase({ transaction }),
      inject: [UPSTREAMS_TRANSACTION],
    },
    {
      provide: GET_UPSTREAM,
      useFactory: (transaction: UpstreamsTransaction): GetUpstream =>
        new GetUpstreamUseCase({ transaction }),
      inject: [UPSTREAMS_TRANSACTION],
    },
    {
      provide: UPDATE_UPSTREAM,
      useFactory: (
        transaction: UpstreamsTransaction,
        sealer: CredentialSealer,
        clock: Clock,
      ): UpdateUpstream => new UpdateUpstreamUseCase({ transaction, sealer, clock }),
      inject: [UPSTREAMS_TRANSACTION, CREDENTIAL_SEALER, CLOCK],
    },
    {
      provide: ARCHIVE_UPSTREAM,
      useFactory: (transaction: UpstreamsTransaction, clock: Clock): ArchiveUpstream =>
        new ArchiveUpstreamUseCase({ transaction, clock }),
      inject: [UPSTREAMS_TRANSACTION, CLOCK],
    },
    {
      provide: ROTATE_UPSTREAM_CREDENTIAL,
      useFactory: (
        transaction: UpstreamsTransaction,
        sealer: CredentialSealer,
        clock: Clock,
      ): RotateUpstreamCredential =>
        new RotateUpstreamCredentialUseCase({ transaction, sealer, clock }),
      inject: [UPSTREAMS_TRANSACTION, CREDENTIAL_SEALER, CLOCK],
    },
    {
      provide: TEST_UPSTREAM_CONNECTION,
      useFactory: (
        slots: ConnectionSlots,
        rateLimiter: ConnectionRateLimiter,
        client: UpstreamMcpClient,
      ): TestUpstreamConnection =>
        new TestUpstreamConnectionUseCase({ slots, rateLimiter, client }),
      inject: [CONNECTION_SLOTS, CONNECTION_RATE_LIMITER, UPSTREAM_MCP_CLIENT],
    },
    {
      provide: SYNC_UPSTREAM_TOOLS,
      useFactory: (
        transaction: ToolsTransaction,
        slots: ConnectionSlots,
        rateLimiter: ConnectionRateLimiter,
        opener: CredentialOpener,
        client: UpstreamMcpClient,
        fingerprinter: ToolFingerprinter,
        ids: IdGenerator,
        clock: Clock,
      ): SyncUpstreamTools =>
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
      useFactory: (transaction: ToolsTransaction): ListTools =>
        new ListToolsUseCase({ transaction }),
      inject: [TOOLS_TRANSACTION],
    },
    {
      provide: GET_TOOL,
      useFactory: (transaction: ToolsTransaction): GetTool => new GetToolUseCase({ transaction }),
      inject: [TOOLS_TRANSACTION],
    },
    {
      provide: UPDATE_TOOL,
      useFactory: (transaction: ToolsTransaction, clock: Clock): UpdateTool =>
        new UpdateToolUseCase({ transaction, clock }),
      inject: [TOOLS_TRANSACTION, CLOCK],
    },
    {
      provide: LIST_TOOL_FINGERPRINTS,
      useFactory: (transaction: ToolsTransaction): ListToolFingerprints =>
        new ListToolFingerprintsUseCase({ transaction }),
      inject: [TOOLS_TRANSACTION],
    },
    {
      provide: APPROVE_TOOL_FINGERPRINT,
      useFactory: (transaction: ToolsTransaction, clock: Clock): ApproveToolFingerprint =>
        new ApproveToolFingerprintUseCase({ transaction, clock }),
      inject: [TOOLS_TRANSACTION, CLOCK],
    },
    {
      provide: REJECT_TOOL_FINGERPRINT,
      useFactory: (transaction: ToolsTransaction, clock: Clock): RejectToolFingerprint =>
        new RejectToolFingerprintUseCase({ transaction, clock }),
      inject: [TOOLS_TRANSACTION, CLOCK],
    },
  ],
})
export class UpstreamsModule {}

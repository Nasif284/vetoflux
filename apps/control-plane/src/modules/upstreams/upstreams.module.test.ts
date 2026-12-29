import { Test, type TestingModule } from "@nestjs/testing";
import { ErrorCodes } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { aConfig } from "../../../test/builders/config.builder.ts";
import { ConfigModule } from "../../shared/infrastructure/config/config.module.ts";
import { PRISMA_CLIENT, PrismaModule } from "../../shared/infrastructure/prisma/prisma.module.ts";
import { UserId } from "../../shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../shared/domain/value-objects/workspace-id.value-object.ts";
import { ADD_UPSTREAM } from "./application/ports/use-cases/add-upstream.use-case.port.ts";
import { ARCHIVE_UPSTREAM } from "./application/ports/use-cases/archive-upstream.use-case.port.ts";
import { GET_UPSTREAM } from "./application/ports/use-cases/get-upstream.use-case.port.ts";
import { LIST_UPSTREAMS } from "./application/ports/use-cases/list-upstreams.use-case.port.ts";
import { ROTATE_UPSTREAM_CREDENTIAL } from "./application/ports/use-cases/rotate-upstream-credential.use-case.port.ts";
import { UPDATE_UPSTREAM } from "./application/ports/use-cases/update-upstream.use-case.port.ts";
import { APPROVE_TOOL_FINGERPRINT } from "./application/ports/use-cases/tools/approve-tool-fingerprint.use-case.port.ts";
import { LIST_TOOL_FINGERPRINTS } from "./application/ports/use-cases/tools/list-tool-fingerprints.use-case.port.ts";
import { REJECT_TOOL_FINGERPRINT } from "./application/ports/use-cases/tools/reject-tool-fingerprint.use-case.port.ts";
import { GET_TOOL } from "./application/ports/use-cases/tools/get-tool.use-case.port.ts";
import { LIST_TOOLS } from "./application/ports/use-cases/tools/list-tools.use-case.port.ts";
import { SYNC_UPSTREAM_TOOLS } from "./application/ports/use-cases/tools/sync-upstream-tools.use-case.port.ts";
import { UPDATE_TOOL } from "./application/ports/use-cases/tools/update-tool.use-case.port.ts";
import {
  TEST_UPSTREAM_CONNECTION,
  type ITestUpstreamConnection,
} from "./application/ports/use-cases/tools/test-upstream-connection.use-case.port.ts";
import { AddUpstreamUseCase } from "./application/use-cases/add-upstream.use-case.ts";
import { ArchiveUpstreamUseCase } from "./application/use-cases/archive-upstream.use-case.ts";
import { GetUpstreamUseCase } from "./application/use-cases/get-upstream.use-case.ts";
import { ListUpstreamsUseCase } from "./application/use-cases/list-upstreams.use-case.ts";
import { RotateUpstreamCredentialUseCase } from "./application/use-cases/rotate-upstream-credential.use-case.ts";
import { UpdateUpstreamUseCase } from "./application/use-cases/update-upstream.use-case.ts";
import { ApproveToolFingerprintUseCase } from "./application/use-cases/tools/approve-tool-fingerprint.use-case.ts";
import { ListToolFingerprintsUseCase } from "./application/use-cases/tools/list-tool-fingerprints.use-case.ts";
import { RejectToolFingerprintUseCase } from "./application/use-cases/tools/reject-tool-fingerprint.use-case.ts";
import { GetToolUseCase } from "./application/use-cases/tools/get-tool.use-case.ts";
import { ListToolsUseCase } from "./application/use-cases/tools/list-tools.use-case.ts";
import { UpdateToolUseCase } from "./application/use-cases/tools/update-tool.use-case.ts";
import { SyncUpstreamToolsUseCase } from "./application/use-cases/tools/sync-upstream-tools.use-case.ts";
import { TestUpstreamConnectionUseCase } from "./application/use-cases/tools/test-upstream-connection.use-case.ts";
import { AuthTypes } from "./domain/enums/auth-type.enum.ts";
import { UpstreamKinds } from "./domain/enums/upstream-kind.enum.ts";
import { UpstreamTransports } from "./domain/enums/upstream-transport.enum.ts";
import { isPublicAddress } from "./domain/services/address-classifier.ts";
import { resolveWithDns } from "./infrastructure/services/http/dns-resolver.ts";
import type { IGuardedHttpsTransportDeps } from "./infrastructure/services/http/guarded-https-transport.ts";
import type { ResolveHost } from "./infrastructure/services/http/pinned-lookup.ts";
import type { IMcpClientLimits } from "./infrastructure/services/mcp/http-mcp-client.ts";
import { ToolFingerprintsController } from "./interface/http/controllers/tool-fingerprints.controller.ts";
import { ToolsController } from "./interface/http/controllers/tools.controller.ts";
import { UpstreamConnectionsController } from "./interface/http/controllers/upstream-connections.controller.ts";
import { UpstreamCredentialsController } from "./interface/http/controllers/upstream-credentials.controller.ts";
import { UpstreamsController } from "./interface/http/controllers/upstreams.controller.ts";
import * as upstreamsIndex from "./index.ts";
import {
  MCP_CLIENT_LIMITS,
  UPSTREAM_TRANSPORT_SETTINGS,
  UpstreamsModule,
} from "./upstreams.module.ts";

const USE_CASES = [
  ["AddUpstream", ADD_UPSTREAM, AddUpstreamUseCase],
  ["ListUpstreams", LIST_UPSTREAMS, ListUpstreamsUseCase],
  ["GetUpstream", GET_UPSTREAM, GetUpstreamUseCase],
  ["UpdateUpstream", UPDATE_UPSTREAM, UpdateUpstreamUseCase],
  ["ArchiveUpstream", ARCHIVE_UPSTREAM, ArchiveUpstreamUseCase],
  ["RotateUpstreamCredential", ROTATE_UPSTREAM_CREDENTIAL, RotateUpstreamCredentialUseCase],
  ["TestUpstreamConnection", TEST_UPSTREAM_CONNECTION, TestUpstreamConnectionUseCase],
  ["SyncUpstreamTools", SYNC_UPSTREAM_TOOLS, SyncUpstreamToolsUseCase],
  ["ListTools", LIST_TOOLS, ListToolsUseCase],
  ["GetTool", GET_TOOL, GetToolUseCase],
  ["UpdateTool", UPDATE_TOOL, UpdateToolUseCase],
  ["ApproveToolFingerprint", APPROVE_TOOL_FINGERPRINT, ApproveToolFingerprintUseCase],
  ["ListToolFingerprints", LIST_TOOL_FINGERPRINTS, ListToolFingerprintsUseCase],
  ["RejectToolFingerprint", REJECT_TOOL_FINGERPRINT, RejectToolFingerprintUseCase],
] as const;

const CONTROLLERS = [
  UpstreamsController,
  UpstreamCredentialsController,
  UpstreamConnectionsController,
  ToolsController,
  ToolFingerprintsController,
] as const;

const SHARED_IMPORTS = [ConfigModule.forRoot(aConfig().build()), PrismaModule];

async function compile(): Promise<TestingModule> {
  return Test.createTestingModule({ imports: [...SHARED_IMPORTS, UpstreamsModule] }).compile();
}

describe("UpstreamsModule", () => {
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

  it("registers exactly these five controllers", () => {
    const controllers: unknown = Reflect.getMetadata("controllers", UpstreamsModule);

    expect(controllers).toEqual([...CONTROLLERS]);
  });

  it("reaches upstreams only through the cancellable resolver and public addresses, within limits", async () => {
    const moduleRef = await compile();

    const settings = moduleRef.get<IGuardedHttpsTransportDeps>(UPSTREAM_TRANSPORT_SETTINGS, {
      strict: false,
    });

    expect(settings.resolveHost).toBe(resolveWithDns);
    expect(settings.isAllowedAddress).toBe(isPublicAddress);
    expect(settings.limits).toEqual({
      connectMs: 5000,
      operationMs: 15000,
      maxResponseBytes: 2 * 1024 * 1024,
    });
    await moduleRef.close();
  });

  it("limits how much of an upstream's answer the MCP client reads", async () => {
    const moduleRef = await compile();

    expect(moduleRef.get<IMcpClientLimits>(MCP_CLIENT_LIMITS, { strict: false })).toEqual({
      maxEventBytes: 1024 * 1024,
      maxPages: 20,
      maxTools: 1000,
      maxCursorLength: 1024,
      maxServerRequests: 20,
      endSessionMs: 1000,
    });
    await moduleRef.close();
  });

  it("builds the transport from those settings, so a private DNS answer is refused", async () => {
    const resolved: string[] = [];
    const resolveHost: ResolveHost = (hostname, _options, callback) => {
      resolved.push(hostname);
      callback(null, [{ address: "10.0.0.1", family: 4 }]);
    };
    const settings: IGuardedHttpsTransportDeps = {
      resolveHost,
      isAllowedAddress: isPublicAddress,
      limits: { connectMs: 1000, operationMs: 2000, maxResponseBytes: 1024 },
    };
    // Only the rate limiter reaches the database here, so a stand-in lets every call through.
    const prisma = {
      $queryRaw: () => Promise.resolve([{ allowed: true }]),
      $disconnect: () => Promise.resolve(),
    };
    const moduleRef = await Test.createTestingModule({
      imports: [...SHARED_IMPORTS, UpstreamsModule],
    })
      .overrideProvider(UPSTREAM_TRANSPORT_SETTINGS)
      .useValue(settings)
      .overrideProvider(PRISMA_CLIENT)
      .useValue(prisma)
      .compile();
    const testConnection = moduleRef.get<ITestUpstreamConnection>(TEST_UPSTREAM_CONNECTION, {
      strict: false,
    });

    const attempt = testConnection.execute({
      workspaceId: WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f01"),
      userId: UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f02"),
      kind: UpstreamKinds.MCP_REMOTE,
      baseUrl: "https://mcp.example.com/mcp",
      transport: UpstreamTransports.STREAMABLE_HTTP,
      authType: AuthTypes.NONE,
    });

    await expect(attempt).rejects.toMatchObject({ code: ErrorCodes.UPSTREAM_UNREACHABLE });
    expect(resolved).toEqual(["mcp.example.com"]);
    await moduleRef.close();
  });

  it("imports no other module", () => {
    const imports: unknown = Reflect.getMetadata("imports", UpstreamsModule);

    expect(imports ?? []).toEqual([]);
  });

  it("index.ts exports the module", () => {
    expect(upstreamsIndex.UpstreamsModule).toBe(UpstreamsModule);
  });

  it("index.ts exports every use case token and no use case class", () => {
    const exported: Record<string, unknown> = { ...upstreamsIndex };
    for (const [, token, useCase] of USE_CASES) {
      expect(Object.values(exported)).toContain(token);
      expect(exported).not.toHaveProperty(useCase.name);
    }
  });
});

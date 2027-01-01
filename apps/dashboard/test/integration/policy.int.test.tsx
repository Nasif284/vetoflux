import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPoliciesService } from "../../src/features/policies/services/policies.service.ts";
import { ApiError } from "../../src/shared/api-client/api-error.ts";
import { createHttpClient } from "../../src/shared/api-client/http-client.ts";
import { FakeApiServer } from "../fakes/fake-api-server.ts";

describe("policies contract and fakes", () => {
  let server: FakeApiServer;

  beforeEach(() => {
    server = new FakeApiServer({ delayMs: 0 });
    vi.stubGlobal("fetch", server.fetch);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function createAuthedService(email = "arjun@acmepay.in") {
    const user = server.seedUser({ email });
    const workspace = server.seedWorkspace({ slug: "acmepay", name: "AcmePay", owner: user });
    const { accessToken } = server.seedSession(user);
    const http = createHttpClient({
      baseUrl: "http://localhost:3000",
      getAccessToken: () => accessToken,
      onRefreshRequired: () => Promise.resolve(accessToken),
      onUnauthenticated: () => undefined,
    });
    return {
      workspaceId: workspace.id,
      userId: user.id,
      service: createPoliciesService(http),
    };
  }

  it("returns 404 for active policy and draft by default, and an empty versions list", async () => {
    const { workspaceId, service } = createAuthedService();

    await expect(service.getActivePolicy(workspaceId)).rejects.toMatchObject({
      status: 404,
      code: "VF_NOT_FOUND",
    });
    await expect(service.getDraft(workspaceId)).rejects.toMatchObject({
      status: 404,
      code: "VF_NOT_FOUND",
    });

    const versions = await service.listVersions(workspaceId, 1);
    expect(versions.items).toEqual([]);
    expect(versions.meta.totalItems).toBe(0);
  });

  it("omits null fields from PUT /policies/draft and supports create, update, validate, publish, discard and versions", async () => {
    const { workspaceId, service } = createAuthedService();

    const created = await service.createDraft(workspaceId);
    expect(created.status).toBe("draft");
    expect(created.version).toBe(1);
    expect(created.versionNo).toBe(1);
    expect(created.rules).toEqual([]);

    // Creating a second draft while one exists returns 409 VF_DRAFT_EXISTS.
    await expect(service.createDraft(workspaceId)).rejects.toMatchObject({
      status: 409,
      code: "VF_DRAFT_EXISTS",
    });

    const updated = await service.updateDraft(workspaceId, {
      version: created.version,
      rules: [
        {
          ruleKey: "block-wire-transfer",
          name: "Block wire transfer",
          description: null,
          priority: 10,
          expression: 'tool.name == "wire_transfer"',
          action: "block",
          approvalRoute: null,
          agentMessage: "Wire transfers are blocked.",
          templateId: null,
          isEnabled: true,
        },
      ],
    });

    const putRequest = server.requests.find((req) => req.method === "PUT");
    expect(putRequest).toBeDefined();
    const sentBody = putRequest?.body as {
      rules: Record<string, unknown>[];
    };
    expect(sentBody.rules[0]).not.toHaveProperty("description");
    expect(sentBody.rules[0]).not.toHaveProperty("approvalRoute");
    expect(sentBody.rules[0]).not.toHaveProperty("templateId");
    expect(sentBody.rules[0]).toHaveProperty("agentMessage", "Wire transfers are blocked.");

    expect(updated.version).toBe(2);
    expect(updated.validatedAt).toBeNull();
    expect(updated.rules).toHaveLength(1);

    // Stale version returns 409 VF_VERSION_CONFLICT.
    await expect(
      service.updateDraft(workspaceId, { version: 1, rules: updated.rules }),
    ).rejects.toMatchObject({
      status: 409,
      code: "VF_VERSION_CONFLICT",
    });

    // Publishing before validation returns 422 VF_DRAFT_NOT_VALIDATED.
    await expect(
      service.publishDraft(workspaceId, { version: updated.version, changeNote: "Initial policy" }),
    ).rejects.toMatchObject({
      status: 422,
      code: "VF_DRAFT_NOT_VALIDATED",
    });

    const validation = await service.validateDraft(workspaceId);
    expect(validation.version).toBe(2);
    expect(validation.versionNo).toBe(1);
    expect(validation.warnings).toEqual([]);

    const published = await service.publishDraft(workspaceId, {
      version: validation.version,
      changeNote: "Initial policy",
    });
    expect(published.status).toBe("published");
    expect(published.changeNote).toBe("Initial policy");
    expect(published.publishedAt).not.toBeNull();

    const active = await service.getActivePolicy(workspaceId);
    expect(active.versionNo).toBe(1);
    expect(active.rules[0]?.ruleKey).toBe("block-wire-transfer");

    // Start draft v2 from active v1, then discard it.
    const draft2 = await service.createDraft(workspaceId, 1);
    expect(draft2.versionNo).toBe(2);
    expect(draft2.basedOnVersionNo).toBe(1);
    expect(draft2.rules).toHaveLength(1);

    await service.discardDraft(workspaceId);
    await expect(service.getDraft(workspaceId)).rejects.toMatchObject({
      status: 404,
      code: "VF_NOT_FOUND",
    });

    const versions = await service.listVersions(workspaceId, 1);
    expect(versions.items.map((v) => [v.versionNo, v.status])).toEqual([
      [2, "discarded"],
      [1, "published"],
    ]);

    const discardedV2 = await service.getVersion(workspaceId, 2);
    expect(discardedV2.status).toBe("discarded");
    expect(discardedV2.rules).toHaveLength(1);
  });

  it("lists rule templates and enforces manage roles on write routes", async () => {
    const { workspaceId, service } = createAuthedService();
    const templates = await service.listRuleTemplates(null, 1);
    expect(templates.items.length).toBeGreaterThan(0);

    const paymentTemplates = await service.listRuleTemplates("payments", 1);
    expect(paymentTemplates.items.every((t) => t.category === "payments")).toBe(true);

    // A viewer in the same workspace can read versions but cannot create a draft.
    const viewer = server.seedUser({ email: "viewer@acmepay.in" });
    server.seedMember(workspaceId, viewer, "viewer");
    const { accessToken: viewerToken } = server.seedSession(viewer);
    const viewerService = createPoliciesService(
      createHttpClient({
        baseUrl: "http://localhost:3000",
        getAccessToken: () => viewerToken,
        onRefreshRequired: () => Promise.resolve(viewerToken),
        onUnauthenticated: () => undefined,
      }),
    );

    await expect(viewerService.listVersions(workspaceId, 1)).resolves.toMatchObject({
      items: [],
    });
    let err: unknown;
    try {
      await viewerService.createDraft(workspaceId);
    } catch (caught) {
      err = caught;
    }
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(403);
  });
});

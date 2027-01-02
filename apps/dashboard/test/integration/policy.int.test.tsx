import { cleanup, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPoliciesService } from "../../src/features/policies/services/policies.service.ts";
import { ApiError } from "../../src/shared/api-client/api-error.ts";
import { createHttpClient } from "../../src/shared/api-client/http-client.ts";
import { FakeApiServer } from "../fakes/fake-api-server.ts";
import { POLICIES_URL, setupPolicies, WS_ID } from "../support/policies-kit.tsx";
import { renderApp } from "../support/render-app.tsx";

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

describe("policy page", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("says that every call is blocked when nothing is published", async () => {
    setupPolicies("owner");
    renderApp({ initialEntries: [POLICIES_URL] });

    await screen.findByRole("heading", { name: "No policy is published" });
    expect(
      screen.getByText("Every tool call is blocked until you publish one."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start draft" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^policies/i })).toHaveAttribute(
      "aria-current",
      "page",
    );

    cleanup();
    vi.unstubAllGlobals();
    setupPolicies("viewer");
    renderApp({ initialEntries: [POLICIES_URL] });

    await screen.findByRole("heading", { name: "No policy is published" });
    expect(screen.queryByRole("button", { name: "Start draft" })).not.toBeInTheDocument();
  });

  it("shows a retry when the policy cannot be loaded", async () => {
    const { server, userId } = setupPolicies("owner");
    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 2,
      status: "published",
      publishedBy: userId,
      changeNote: "Hold emails after outside content",
      rules: [
        {
          ruleKey: "block-delete-customer",
          name: "Never delete customers",
          description: "Never delete customers",
          priority: 10,
          expression: 'tool.name == "delete_customer"',
          action: "block",
          approvalRoute: null,
          agentMessage: null,
          templateId: null,
          isEnabled: true,
        },
      ],
    });
    const baseFetch = server.fetch;
    let remainingFailures = 2; // Initial request + 1 automatic retry
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith("/policies/active") && remainingFailures > 0) {
        remainingFailures -= 1;
        return new Response(
          JSON.stringify({
            statusCode: 500,
            message: "SERVER MESSAGE",
            error: { code: "VF_INTERNAL", ruleId: null, requestId: "req_test", retryable: true },
          }),
          { status: 500, headers: { "content-type": "application/json" } },
        );
      }
      return baseFetch(input, init);
    });

    const app = renderApp({ initialEntries: [POLICIES_URL] });
    await screen.findByRole("alert");
    expect(screen.getByText("Something went wrong. Try again.")).toBeInTheDocument();

    await app.user.click(screen.getByRole("button", { name: "Retry" }));
    await screen.findByText("block-delete-customer");
    expect(screen.getByText("Active v2")).toBeInTheDocument();
  });

  it("shows rule text as text, and hidden characters as codes", async () => {
    const { server, userId } = setupPolicies("owner");
    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 1,
      status: "published",
      publishedBy: userId,
      changeNote: "<script>alert(1)</script>",
      rules: [
        {
          ruleKey: "block-delete-customer",
          name: "<b>Never</b> delete",
          description: "<b>Never</b> delete",
          priority: 10,
          expression: 'tool.name == "delete_\u200Bcustomer"',
          action: "block",
          approvalRoute: null,
          agentMessage: null,
          templateId: null,
          isEnabled: true,
        },
      ],
    });

    const app = renderApp({ initialEntries: [POLICIES_URL] });
    await screen.findByText("block-delete-customer");
    expect(screen.getByText("⟨U+200B⟩")).toBeInTheDocument();
    expect(screen.getByText(/<b>Never<\/b> delete/)).toBeInTheDocument();
    expect(app.container.querySelector("script")).toBeNull();
    expect(app.container.querySelector("b")).toBeNull();
  });

  it("never says that the gateway enforces the policy now", async () => {
    const { server, userId } = setupPolicies("owner");
    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 2,
      status: "published",
      publishedBy: userId,
      changeNote: "Hold emails after outside content",
      rules: [
        {
          ruleKey: "log-production-writes",
          name: "Record writes by production agents",
          description: "Record writes by production agents",
          priority: 20,
          expression: 'agent.environment == "production" && tool.writes_data',
          action: "log_only",
          approvalRoute: null,
          agentMessage: null,
          templateId: null,
          isEnabled: false,
        },
      ],
    });

    renderApp({ initialEntries: [POLICIES_URL] });
    await screen.findByText("log-production-writes");
    expect(screen.getByText(/This is the published policy\./)).toBeInTheDocument();
    expect(screen.queryByText(/enforces.*now/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/within about 5 seconds/i)).not.toBeInTheDocument();
  });

  it("opens the existing draft when someone else started one", async () => {
    const { server, userId } = setupPolicies("owner");
    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 2,
      status: "published",
      publishedBy: userId,
      changeNote: "Hold emails after outside content",
      rules: [
        {
          ruleKey: "block-delete-customer",
          name: "Never delete customers",
          description: "Never delete customers",
          priority: 10,
          expression: 'tool.name == "delete_customer"',
          action: "block",
          approvalRoute: null,
          agentMessage: null,
          templateId: null,
          isEnabled: true,
        },
      ],
    });

    const app = renderApp({ initialEntries: [POLICIES_URL] });
    await screen.findByText("block-delete-customer");
    expect(screen.queryByText("Draft")).not.toBeInTheDocument();

    // Someone else starts a draft in the background before we click Start draft.
    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 3,
      status: "draft",
      basedOnVersionNo: 2,
      rules: [],
    });

    await app.user.click(screen.getByRole("button", { name: "Start draft" }));
    // Until Step 5 builds the editor page, /w/:slug/policies/draft renders NotFoundPage.
    await screen.findByRole("heading", { name: "Page not found" });

    cleanup();
    const appWithDraft = renderApp({ initialEntries: [POLICIES_URL] });
    await screen.findByText("block-delete-customer");
    expect(await screen.findByText("Draft")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open draft" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Start draft" })).not.toBeInTheDocument();

    await appWithDraft.user.click(screen.getByRole("button", { name: "Open draft" }));
    await screen.findByRole("heading", { name: "Page not found" });
  });

  it("a viewer and an approver see the policy and no Start draft", async () => {
    for (const role of ["viewer", "approver"] as const) {
      cleanup();
      vi.unstubAllGlobals();
      const { server, userId } = setupPolicies(role);
      server.seedPolicyVersion({
        workspaceId: WS_ID,
        versionNo: 2,
        status: "published",
        publishedBy: userId,
        changeNote: "Hold emails after outside content",
        rules: [
          {
            ruleKey: "block-delete-customer",
            name: "Never delete customers",
            description: "Never delete customers",
            priority: 10,
            expression: 'tool.name == "delete_customer"',
            action: "block",
            approvalRoute: null,
            agentMessage: null,
            templateId: null,
            isEnabled: true,
          },
        ],
      });

      renderApp({ initialEntries: [POLICIES_URL] });
      await screen.findByText("block-delete-customer");
      expect(screen.queryByRole("button", { name: /start draft|open draft/i })).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Versions" })).toBeInTheDocument();
    }
  });

  it("shows an error when starting a draft fails and reloads roles on 403", async () => {
    const { server, userId } = setupPolicies("owner");
    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 2,
      status: "published",
      publishedBy: userId,
      changeNote: "Hold emails after outside content",
      rules: [],
    });
    server.setNextPolicyCreateFailure({ status: 500, code: "VF_INTERNAL" });

    const app = renderApp({ initialEntries: [POLICIES_URL] });
    const startButton = await screen.findByRole("button", { name: "Start draft" });

    await app.user.click(startButton);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Something went wrong. Try again.");
    expect(alert).toHaveTextContent(/No draft was started\./);

    server.setNextPolicyCreateFailure({ status: 403, code: "VF_FORBIDDEN" });
    await app.user.click(screen.getByRole("button", { name: "Start draft" }));
    await screen.findByText("Your role doesn’t allow this");
  });
});

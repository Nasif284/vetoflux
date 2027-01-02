import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { button, DRAFT_URL, setupPolicies, WS_ID } from "../support/policies-kit.tsx";
import { renderApp } from "../support/render-app.tsx";

describe("policy publish", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("the publish dialog repeats the warnings and names removed and switched-off rules", async () => {
    const user = userEvent.setup();
    const { server } = setupPolicies("owner");

    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 2,
      status: "published",
      rules: [
        {
          ruleKey: "block-delete-customer",
          name: "Never delete customers",
          priority: 10,
          expression: 'tool.name == "delete_customer"',
          action: "block",
        },
        {
          ruleKey: "log-production-writes",
          name: "Record writes by production agents",
          priority: 20,
          expression: 'agent.env == "prod"',
          action: "log_only",
          isEnabled: true,
        },
        {
          ruleKey: "refund-over-limit",
          name: "Refunds over ₹1,000 need Finance",
          priority: 30,
          expression: 'tool.name == "create_refund"',
          action: "block",
        },
      ],
    });

    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 3,
      status: "draft",
      basedOnVersionNo: 2,
      rules: [
        {
          ruleKey: "block-delete-customer",
          name: "Never delete customers",
          priority: 10,
          expression: 'tool.name == "delete_customer"',
          action: "block",
        },
        {
          ruleKey: "log-production-writes",
          name: "Record writes by production agents",
          priority: 20,
          expression: 'agent.env == "prod"',
          action: "log_only",
          isEnabled: false,
        },
        {
          ruleKey: "refund-over-10000",
          name: "Block refunds over ₹10,000",
          priority: 30,
          expression: 'tool.name == "create_refund" && args.amount_inr > 10000',
          action: "block",
        },
      ],
    });

    server.setNextPolicyValidation({
      warnings: [
        { code: "unguarded_argument", ruleKey: "refund-over-10000", line: 1, column: null },
      ],
    });

    renderApp({ initialEntries: [DRAFT_URL] });
    await screen.findByRole("heading", { name: "Draft v3" });

    await user.click(button(/^Validate$/));
    await waitFor(() => {
      expect(button(/^Publish$/)).toBeEnabled();
    });

    await user.click(button(/^Publish$/));

    const dialog = await screen.findByRole("dialog", { name: "Publish draft v3?" });
    expect(within(dialog).getByText("1 warning")).toBeInTheDocument();
    expect(
      within(dialog).getByText(/This rule also blocks calls that do not have this argument/),
    ).toBeInTheDocument();
    expect(within(dialog).getByText("refund-over-10000")).toBeInTheDocument();
    expect(within(dialog).getByText("refund-over-limit")).toBeInTheDocument();
    expect(within(dialog).getByText("log-production-writes")).toBeInTheDocument();

    // Missing change note shows inline validation error instead of submitting.
    await user.click(within(dialog).getByRole("button", { name: "Publish v3" }));
    expect(within(dialog).getByText("Enter a change note.")).toBeInTheDocument();
  });

  it("publishes exactly the validated version", async () => {
    const user = userEvent.setup();
    const { server } = setupPolicies("owner");

    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 2,
      status: "published",
      rules: [
        {
          ruleKey: "block-delete-customer",
          name: "Never delete customers",
          priority: 10,
          expression: 'tool.name == "delete_customer"',
          action: "block",
        },
      ],
    });

    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 3,
      status: "draft",
      basedOnVersionNo: 2,
      version: 4,
      rules: [
        {
          ruleKey: "block-delete-customer",
          name: "Never delete customers",
          priority: 10,
          expression: 'tool.name == "delete_customer"',
          action: "block",
        },
      ],
    });

    const sentBodies: Array<Record<string, unknown>> = [];
    const baseFetch = server.fetch.bind(server);
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const method = input instanceof Request ? input.method : (init?.method ?? "GET");
      if (url.includes("/policies/draft/publish") && method === "POST") {
        const rawBody =
          input instanceof Request
            ? await input.clone().text()
            : typeof init?.body === "string"
              ? init.body
              : "";
        if (rawBody !== "") {
          sentBodies.push(JSON.parse(rawBody) as Record<string, unknown>);
        }
      }
      return baseFetch(input, init);
    });

    server.setNextPolicyValidation({
      warnings: [
        { code: "unguarded_argument", ruleKey: "refund-over-10000", line: 1, column: null },
      ],
    });

    renderApp({ initialEntries: [DRAFT_URL] });
    await screen.findByRole("heading", { name: "Draft v3" });

    await user.click(button(/^Validate$/));
    await waitFor(() => {
      expect(button(/^Publish$/)).toBeEnabled();
    });

    await user.click(button(/^Publish$/));
    const dialog = await screen.findByRole("dialog", { name: "Publish draft v3?" });
    await user.type(within(dialog).getByLabelText("Change note · required"), "Block refunds");
    await user.click(within(dialog).getByRole("button", { name: "Publish v3" }));

    await screen.findByText("Active v3");
    expect(sentBodies).toEqual([{ version: 4, changeNote: "Block refunds" }]);
    expect(screen.getByText("Policy v3 published.")).toBeInTheDocument();
    expect(screen.getByText("The gateway follows within a few seconds.")).toBeInTheDocument();
  });

  it("a conflict while publishing publishes nothing and loads the draft again", async () => {
    const user = userEvent.setup();
    const { server } = setupPolicies("owner");

    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 2,
      status: "published",
      rules: [
        {
          ruleKey: "block-delete-customer",
          name: "Never delete customers",
          priority: 10,
          expression: 'tool.name == "delete_customer"',
          action: "block",
        },
      ],
    });

    const draft = server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 3,
      status: "draft",
      basedOnVersionNo: 2,
      version: 1,
      rules: [
        {
          ruleKey: "block-delete-customer",
          name: "Never delete customers",
          priority: 10,
          expression: 'tool.name == "delete_customer"',
          action: "block",
        },
      ],
    });

    server.setNextPolicyValidation({
      warnings: [
        { code: "unguarded_argument", ruleKey: "refund-over-10000", line: 1, column: null },
      ],
    });

    renderApp({ initialEntries: [DRAFT_URL] });
    await screen.findByRole("heading", { name: "Draft v3" });

    await user.click(button(/^Validate$/));
    await waitFor(() => {
      expect(button(/^Publish$/)).toBeEnabled();
    });

    await user.click(button(/^Publish$/));
    const dialog = await screen.findByRole("dialog", { name: "Publish draft v3?" });
    await user.type(within(dialog).getByLabelText("Change note · required"), "Publish note");

    // Another tab updates the draft before Publish v3 is clicked.
    draft.version = 2;
    draft.validatedAt = null;
    draft.rules = [
      ...draft.rules,
      {
        ruleKey: "other-tab-rule",
        name: "Added in another tab",
        description: null,
        priority: 20,
        expression: 'tool.name == "export_data"',
        action: "block",
        approvalRoute: null,
        agentMessage: null,
        templateId: null,
        isEnabled: true,
      },
    ];

    await user.click(within(dialog).getByRole("button", { name: "Publish v3" }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(await screen.findByText("Nothing was published")).toBeInTheDocument();
    expect(
      screen.getByText(/The draft was changed in another tab or by someone else/),
    ).toBeInTheDocument();
    expect(await screen.findByText("other-tab-rule")).toBeInTheDocument();
    expect(screen.getByText("Not checked yet")).toBeInTheDocument();
  });

  it("a lost answer is never sent twice", async () => {
    const user = userEvent.setup();
    const { server } = setupPolicies("owner");

    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 2,
      status: "published",
      rules: [
        {
          ruleKey: "block-delete-customer",
          name: "Never delete customers",
          priority: 10,
          expression: 'tool.name == "delete_customer"',
          action: "block",
        },
      ],
    });

    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 3,
      status: "draft",
      basedOnVersionNo: 2,
      version: 1,
      rules: [
        {
          ruleKey: "block-delete-customer",
          name: "Never delete customers",
          priority: 10,
          expression: 'tool.name == "delete_customer"',
          action: "block",
        },
      ],
    });

    let publishCalls = 0;
    const baseFetch = server.fetch.bind(server);
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const method = input instanceof Request ? input.method : (init?.method ?? "GET");
      if (url.includes("/policies/draft/publish") && method === "POST") {
        publishCalls += 1;
        throw new TypeError("network down");
      }
      return baseFetch(input, init);
    });

    server.setNextPolicyValidation({
      warnings: [
        { code: "unguarded_argument", ruleKey: "refund-over-10000", line: 1, column: null },
      ],
    });

    renderApp({ initialEntries: [DRAFT_URL] });
    await screen.findByRole("heading", { name: "Draft v3" });

    await user.click(button(/^Validate$/));
    await waitFor(() => {
      expect(button(/^Publish$/)).toBeEnabled();
    });

    await user.click(button(/^Publish$/));
    const dialog = await screen.findByRole("dialog", { name: "Publish draft v3?" });
    await user.type(within(dialog).getByLabelText("Change note · required"), "Publish note");
    await user.click(within(dialog).getByRole("button", { name: "Publish v3" }));

    expect(await screen.findByText("We lost the answer")).toBeInTheDocument();
    expect(
      screen.getByText(/v3 may be published. Check the Policy page before you try again./),
    ).toBeInTheDocument();
    expect(button(/^Open the policy$/)).toBeInTheDocument();
    expect(publishCalls).toBe(1);
  });
});

import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FakeApiServer } from "../fakes/fake-api-server.ts";
import type { ISeedPolicyRuleOptions } from "../fakes/fake-policies.ts";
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
    expect(screen.queryByText("Loaded the latest version")).not.toBeInTheDocument();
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
    expect(button(/^Publish$/)).toBeDisabled();
    expect(button(/^Validate$/)).toBeDisabled();
    expect(button(/^Discard draft$/)).toBeDisabled();
    expect(
      screen.getByText(/v3 may be published. Check the Policy page before you try again./),
    ).toBeInTheDocument();
    expect(button(/^Open the policy$/)).toBeInTheDocument();
    expect(publishCalls).toBe(1);
  });

  it("discard stops when the draft is another one", async () => {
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
        {
          ruleKey: "refund-over-10000",
          name: "Block refunds over 10000",
          priority: 20,
          expression: 'tool.name == "create_refund" && args.amount_inr > 10000',
          action: "block",
        },
      ],
    });

    let deleteCalls = 0;
    const baseFetch = server.fetch.bind(server);
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const method = input instanceof Request ? input.method : (init?.method ?? "GET");
      if (url.includes("/policies/draft") && method === "DELETE") {
        deleteCalls += 1;
      }
      return baseFetch(input, init);
    });

    renderApp({ initialEntries: [DRAFT_URL] });
    await screen.findByRole("heading", { name: "Draft v3" });

    await user.click(button(/^Discard draft$/));
    const dialog = await screen.findByRole("dialog", { name: "Discard draft v3?" });
    expect(within(dialog).getByText("Based on v2 · 1 new")).toBeInTheDocument();
    expect(within(dialog).getByText(/v3 is closed and can’t be published\./)).toBeInTheDocument();
    expect(within(dialog).getByText(/The published policy \(v2\) stays as it is\./)).toBeInTheDocument();

    // Another draft replaces v3 before the user confirms Discard draft.
    Object.assign(draft, { id: "pol_v4_other", versionNo: 4 });

    await user.click(within(dialog).getByRole("button", { name: "Discard draft" }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(deleteCalls).toBe(0);
    expect(await screen.findByText("Nothing was discarded")).toBeInTheDocument();
    expect(button(/^Validate$/)).toBeDisabled();
    expect(
      screen.getByText("There is another draft now. Load it before you decide."),
    ).toBeInTheDocument();

    await user.click(button(/^Load the latest version$/));
    expect(await screen.findByRole("heading", { name: "Draft v4" })).toBeInTheDocument();
  });

  it("discards the draft and returns to the Policy page", async () => {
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

    renderApp({ initialEntries: [DRAFT_URL] });
    await screen.findByRole("heading", { name: "Draft v3" });

    await user.click(button(/^Discard draft$/));
    const dialog = await screen.findByRole("dialog", { name: "Discard draft v3?" });
    await user.click(within(dialog).getByRole("button", { name: "Discard draft" }));

    expect(await screen.findByRole("heading", { name: "Policy" })).toBeInTheDocument();
    expect(screen.getByText("Active v2")).toBeInTheDocument();
    expect(await screen.findByText("Draft discarded.")).toBeInTheDocument();
  });

  const REFUND_RULE = {
    ruleKey: "refund",
    name: "Refunds",
    priority: 10,
    expression: 'tool.name == "create_refund"',
    action: "block",
  } as const;

  function seedActiveAndDraft(server: FakeApiServer, ...draftRules: ISeedPolicyRuleOptions[]): void {
    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 2,
      status: "published",
      rules: [REFUND_RULE],
    });
    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 3,
      status: "draft",
      basedOnVersionNo: 2,
      rules: draftRules,
    });
  }

  async function validateAndOpenPublish(user: UserEvent): Promise<void> {
    await screen.findByRole("heading", { name: "Draft v3" });
    await user.click(button(/^Validate$/));
    await waitFor(() => {
      expect(button(/^Publish$/)).toBeEnabled();
    });
    await user.click(button(/^Publish$/));
  }

  it("a draft with an unfinished rule can be discarded and left", async () => {
    const user = userEvent.setup();
    const { server } = setupPolicies("owner");
    seedActiveAndDraft(server, REFUND_RULE);
    renderApp({ initialEntries: [DRAFT_URL] });
    await screen.findByRole("heading", { name: "Draft v3" });
    await user.click(button(/^Add rule$/));

    await user.click(button(/^Discard draft$/));
    const dialog = await screen.findByRole("dialog", { name: "Discard draft v3?" });
    await user.click(within(dialog).getByRole("button", { name: "Discard draft" }));

    expect(await screen.findByRole("heading", { name: "Policy" })).toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "Start draft" }));
    expect(await screen.findByRole("heading", { name: "Draft v4" })).toBeInTheDocument();
    expect(screen.getByText("Based on v2 · 1 rule · Saved")).toBeInTheDocument();
  });

  it("a refused publish is not called a lost answer", async () => {
    const user = userEvent.setup();
    const { server } = setupPolicies("owner");
    seedActiveAndDraft(server, REFUND_RULE);
    server.setNextPolicyPublishFailure({ status: 400, code: "VF_VALIDATION_FAILED" });
    renderApp({ initialEntries: [DRAFT_URL] });
    await validateAndOpenPublish(user);

    await user.type(await screen.findByLabelText("Change note · required"), "Note");
    await user.click(button(/^Publish v3$/));

    expect(await screen.findByText("Nothing was published")).toBeInTheDocument();
    expect(screen.queryByText("We lost the answer")).not.toBeInTheDocument();
  });

  it("does not send a change note with a hidden character", async () => {
    const user = userEvent.setup();
    const { server } = setupPolicies("owner");
    seedActiveAndDraft(server, REFUND_RULE);
    renderApp({ initialEntries: [DRAFT_URL] });
    await validateAndOpenPublish(user);

    await user.click(await screen.findByLabelText("Change note · required"));
    await user.paste("First line\nSecond\u200b line");
    await user.click(button(/^Publish v3$/));

    expect(
      await screen.findByText("Remove the hidden characters from the note."),
    ).toBeInTheDocument();
    expect(server.requests.filter(({ path }) => path.endsWith("/draft/publish"))).toEqual([]);
  });

  it("names a rule that changed and was switched off under both", async () => {
    const user = userEvent.setup();
    const { server } = setupPolicies("owner");
    seedActiveAndDraft(
      server,
      { ...REFUND_RULE, action: "allow", isEnabled: false },
      { ...REFUND_RULE, ruleKey: "other" },
    );
    renderApp({ initialEntries: [DRAFT_URL] });
    await validateAndOpenPublish(user);

    const dialog = await screen.findByRole("dialog", { name: "Publish draft v3?" });
    expect(
      within(dialog).getByText("Valid · 1 new, 1 changed, 1 switched off since v2"),
    ).toBeVisible();
  });

  it("opens no publish dialog while the published policy is unknown", async () => {
    const user = userEvent.setup();
    const { server } = setupPolicies("owner");
    seedActiveAndDraft(server, REFUND_RULE);
    let isDown = true;
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      return isDown && url.endsWith("/policies/active")
        ? Promise.reject(new TypeError("network down"))
        : server.fetch(input, init);
    });
    renderApp({ initialEntries: [DRAFT_URL] });
    await validateAndOpenPublish(user);

    expect(await screen.findByText("The published policy could not be loaded")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    isDown = false;
    await user.click(button(/^Publish$/));
    const dialog = await screen.findByRole("dialog", { name: "Publish draft v3?" });
    expect(within(dialog).getByText("Valid · no rule changes since v2")).toBeVisible();
  });
});

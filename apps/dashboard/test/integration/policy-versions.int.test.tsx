import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { button, POLICIES_URL, setupPolicies, WS_ID } from "../support/policies-kit.tsx";
import { renderApp } from "../support/render-app.tsx";

const VERSIONS_URL = `${POLICIES_URL}/versions`;

describe("policy versions", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });
  it("shows drafts and discarded versions as such", async () => {
    const user = userEvent.setup();
    const { server } = setupPolicies("owner");

    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 1,
      status: "published",
      changeNote: "First rules from templates",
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
      versionNo: 2,
      status: "published",
      changeNote: "Block refunds over 10000",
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

    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 3,
      status: "discarded",
      basedOnVersionNo: 2,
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
      versionNo: 4,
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
      ],
    });

    renderApp({ initialEntries: [POLICIES_URL] });
    await screen.findByRole("heading", { name: "Policy" });

    await user.click(await screen.findByRole("button", { name: /^Versions$/ }));

    expect(await screen.findByRole("heading", { name: "Policy versions" })).toBeInTheDocument();
    const table = await screen.findByRole("table");
    expect(within(table).getByText("Draft")).toBeInTheDocument();
    expect(within(table).getByText("Discarded")).toBeInTheDocument();
    expect(within(table).getByText("Active")).toBeInTheDocument();
    expect(within(table).getByText("Superseded")).toBeInTheDocument();
    expect(button(/^Open draft$/)).toBeInTheDocument();
  });

  it("compares rules by key and cuts no condition", async () => {
    const { server } = setupPolicies("owner");
    const longCondition =
      'tool.name == "create_refund" && has(args.amount_inr) && args.amount_inr > 10000 && session.region == "ap-south-1" && !agent.tags.contains("trusted-billing")';

    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 1,
      status: "published",
      changeNote: "Initial policy",
      rules: [
        {
          ruleKey: "block-delete-customer",
          name: "Never delete customers",
          priority: 10,
          expression: 'tool.name == "delete_customer"',
          action: "block",
        },
        {
          ruleKey: "refund-over-limit",
          name: "Refund limit",
          priority: 20,
          expression: 'tool.name == "create_refund" && args.amount_inr > 5000',
          action: "require_approval",
          approvalRoute: "finance",
        },
        {
          ruleKey: "log-production-writes",
          name: "Log writes",
          priority: 30,
          expression: 'tool.kind == "write"',
          action: "log_only",
          isEnabled: true,
        },
      ],
    });

    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 2,
      status: "published",
      changeNote: "Updated rules",
      rules: [
        {
          ruleKey: "block-delete-customer",
          name: "Never delete customers",
          priority: 10,
          expression: 'tool.name == "delete_customer"',
          action: "block",
        },
        {
          ruleKey: "refund-over-limit",
          name: "Refund limit",
          priority: 20,
          expression: longCondition,
          action: "require_approval",
          approvalRoute: "finance",
        },
        {
          ruleKey: "log-production-writes",
          name: "Log writes",
          priority: 30,
          expression: 'tool.kind == "write"',
          action: "log_only",
          isEnabled: false,
        },
        {
          ruleKey: "hold-outbound-after-outside",
          name: "Hold outbound emails",
          priority: 40,
          expression: 'tool.name == "send_email" && session.read_untrusted',
          action: "require_approval",
          approvalRoute: "support-leads",
        },
      ],
    });

    renderApp({ initialEntries: [`${VERSIONS_URL}?from=1&to=2`] });

    expect(await screen.findByRole("heading", { name: "Compare v1 → v2" })).toBeInTheDocument();
    expect(await screen.findByText(new RegExp(longCondition.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")))).toBeInTheDocument();
    expect(screen.getByText(/log-production-writes · switched on/)).toBeInTheDocument();
    expect(screen.getByText(/log-production-writes · switched off/)).toBeInTheDocument();
    expect(screen.getByText(/hold-outbound-after-outside · require approval → support-leads/)).toBeInTheDocument();
    expect(screen.getByText("1 other rule unchanged")).toBeInTheDocument();
  });

  it("ignores invalid numbers in the URL", async () => {
    const { server } = setupPolicies("owner");

    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 1,
      status: "superseded",
      changeNote: "First",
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
      versionNo: 2,
      status: "published",
      changeNote: "Second",
      rules: [
        {
          ruleKey: "block-delete-customer",
          name: "Never delete customers",
          priority: 10,
          expression: 'tool.name == "delete_customer"',
          action: "block",
        },
        {
          ruleKey: "log-writes",
          name: "Log writes",
          priority: 20,
          expression: 'tool.kind == "write"',
          action: "log_only",
        },
      ],
    });

    renderApp({ initialEntries: [`${VERSIONS_URL}?from=abc&to=999`] });

    expect(await screen.findByRole("heading", { name: "Compare v1 → v2" })).toBeInTheDocument();
    expect(await screen.findByText(/log-writes · log only/)).toBeInTheDocument();
  });

  it("starts a draft from an older version", async () => {
    const user = userEvent.setup();
    const { server } = setupPolicies("owner");

    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 1,
      status: "superseded",
      changeNote: "First",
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
      versionNo: 2,
      status: "published",
      changeNote: "Second",
      rules: [
        {
          ruleKey: "block-delete-customer",
          name: "Never delete customers",
          priority: 10,
          expression: 'tool.name == "delete_customer"',
          action: "block",
        },
        {
          ruleKey: "log-writes",
          name: "Log writes",
          priority: 20,
          expression: 'tool.kind == "write"',
          action: "log_only",
        },
      ],
    });

    renderApp({ initialEntries: [VERSIONS_URL] });

    await user.click(await screen.findByRole("button", { name: "Start draft from v1" }));

    expect(await screen.findByRole("heading", { name: "Draft v3" })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText(/Based on v1 · 1 rule/)).toBeInTheDocument();
    });
  });

  it("compare names every action, and says what differs when the condition does not", async () => {
    const { server } = setupPolicies("owner");
    const base = { expression: "true", action: "block", priority: 10 } as const;
    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 1,
      status: "superseded",
      rules: [
        { ...base, ruleKey: "renamed", name: "Old name" },
        { ...base, ruleKey: "edited-and-off", name: "Edited" },
      ],
    });
    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 2,
      status: "published",
      rules: [
        { ...base, ruleKey: "renamed", name: "New name" },
        { ...base, ruleKey: "edited-and-off", name: "Edited", expression: "false", isEnabled: false },
        { ...base, ruleKey: "let-through", name: "Let through", action: "allow" },
      ],
    });
    renderApp({ initialEntries: [`${VERSIONS_URL}?from=1&to=2`] });

    expect(await screen.findByText("let-through · allow · true")).toBeInTheDocument();
    expect(screen.getByText("renamed · name: Old name")).toBeInTheDocument();
    expect(screen.getByText("renamed · name: New name")).toBeInTheDocument();
    expect(screen.getByText("edited-and-off · block · false · switched off")).toBeInTheDocument();
  });

  it("reaches versions older than the first page", async () => {
    const user = userEvent.setup();
    const { server } = setupPolicies("owner");
    for (let versionNo = 1; versionNo <= 51; versionNo += 1) {
      server.seedPolicyVersion({
        workspaceId: WS_ID,
        versionNo,
        status: versionNo === 51 ? "published" : "superseded",
        rules: [],
      });
    }
    renderApp({ initialEntries: [VERSIONS_URL] });

    expect(await screen.findByText("Showing 1–50 of 51")).toBeInTheDocument();
    await user.click(button(/^Next$/));
    expect(await screen.findByRole("button", { name: "Start draft from v1" })).toBeInTheDocument();
  });
});

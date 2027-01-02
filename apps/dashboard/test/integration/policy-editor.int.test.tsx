import type { QueryClient } from "@tanstack/react-query";
import { act, cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApiErrorFromResponse } from "../../src/shared/api-client/api-error.ts";
import { DRAFT_URL, POLICIES_URL, setupPolicies, WS_ID } from "../support/policies-kit.tsx";
import { renderApp } from "../support/render-app.tsx";

describe("policy editor (read only)", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("renders draft rules, New/Off badges, and opens and closes a rule", async () => {
    const user = userEvent.setup();
    const { server } = setupPolicies("owner");

    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 2,
      status: "published",
      rules: [
        {
          ruleKey: "refund-over-limit",
          name: "Refunds over ₹1,000 need Finance",
          priority: 10,
          expression: 'tool.name == "create_refund"\n  && has(args.amount_inr) && args.amount_inr > 1000',
          action: "require_approval",
          approvalRoute: "finance",
          agentMessage: "Ask Finance to approve refunds over ₹1,000.",
        },
        {
          ruleKey: "log-production-writes",
          name: "Record writes by production agents",
          priority: 20,
          expression: 'agent.env == "prod"',
          action: "log_only",
          isEnabled: false,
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
          ruleKey: "refund-over-limit",
          name: "Refunds over ₹1,000 need Finance",
          priority: 10,
          expression: 'tool.name == "create_refund"\n  && has(args.amount_inr) && args.amount_inr > 1000',
          action: "require_approval",
          approvalRoute: "finance",
          agentMessage: "Ask Finance to approve refunds over ₹1,000.",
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

    renderApp({ initialEntries: [DRAFT_URL] });

    expect(await screen.findByRole("heading", { name: "Draft v3" })).toBeInTheDocument();
    expect(screen.getByText("Not checked yet")).toBeInTheDocument();
    expect(screen.getByText("Based on v2 · 3 rules · Saved")).toBeInTheDocument();
    expect(await screen.findByText("New")).toBeInTheDocument();
    expect(screen.getByText("Off")).toBeInTheDocument();
    expect(screen.getByText("→ finance")).toBeInTheDocument();

    const toggleButton = screen.getByRole("button", { name: /refund-over-limit/ });
    expect(toggleButton).toHaveAttribute("aria-expanded", "false");

    await user.click(toggleButton);

    expect(screen.getByRole("button", { name: /refund-over-limit/ })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    expect(screen.getByLabelText("Key")).toHaveValue("refund-over-limit");
    expect(screen.getByLabelText("Name")).toHaveValue("Refunds over ₹1,000 need Finance");
    expect(screen.getByLabelText("Condition")).toHaveValue(
      'tool.name == "create_refund"\n  && has(args.amount_inr) && args.amount_inr > 1000',
    );
    expect(screen.getByLabelText("Approval route")).toHaveValue("finance");
    expect(screen.getByLabelText("Message to the agent")).toHaveValue(
      "Ask Finance to approve refunds over ₹1,000.",
    );

    await user.click(screen.getByRole("button", { name: /refund-over-limit/ }));
    expect(screen.queryByLabelText("Key")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /refund-over-limit/ })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
  });

  it("shows empty state when the draft has no rules", async () => {
    const { server } = setupPolicies("owner");
    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 3,
      status: "draft",
      basedOnVersionNo: 2,
      rules: [],
    });

    renderApp({ initialEntries: [DRAFT_URL] });

    expect(await screen.findByRole("heading", { name: "Draft v3" })).toBeInTheDocument();
    expect(screen.getByText("Based on v2 · 0 rules · Saved")).toBeInTheDocument();
    expect(screen.getByText("No rules yet")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Start from a template or write your own rule. A policy needs at least one enabled rule.",
      ),
    ).toBeInTheDocument();
  });

  it("shows loading skeleton and recovers from a load error on retry", async () => {
    const user = userEvent.setup();
    const { server } = setupPolicies("owner");
    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 1,
      status: "draft",
      basedOnVersionNo: null,
      rules: [],
    });

    let shouldFail = true;
    const baseFetch = server.fetch;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith("/policies/draft") && shouldFail) {
        return new Response(
          JSON.stringify({
            statusCode: 500,
            message: "Internal error",
            error: { code: "VF_INTERNAL", ruleId: null, requestId: "req_test", retryable: true },
          }),
          { status: 500, headers: { "content-type": "application/json" } },
        );
      }
      return baseFetch(input, init);
    });

    renderApp({ initialEntries: [DRAFT_URL] });

    expect(await screen.findByText("Something went wrong. Try again.")).toBeInTheDocument();
    shouldFail = false;
    await user.click(screen.getByRole("button", { name: "Retry" }));

    expect(await screen.findByRole("heading", { name: "Draft v1" })).toBeInTheDocument();
  });

  it("shows no-draft state and lets an owner start a draft", async () => {
    const user = userEvent.setup();
    setupPolicies("owner");

    renderApp({ initialEntries: [DRAFT_URL] });

    expect(await screen.findByText("There is no draft")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Start one to change the policy. The published policy stays as it is until you publish.",
      ),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Start draft" }));

    expect(await screen.findByRole("heading", { name: "Draft v1" })).toBeInTheDocument();
    expect(screen.getByText("No rules yet")).toBeInTheDocument();
  });

  it("shows no-draft state without Start draft button for a viewer", async () => {
    setupPolicies("viewer");

    renderApp({ initialEntries: [DRAFT_URL] });

    expect(await screen.findByText("There is no draft")).toBeInTheDocument();
    expect(screen.getByText("Owners and admins can start one.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Start draft" })).not.toBeInTheDocument();
  });

  it("a viewer cannot edit and sends no write", async () => {
    const user = userEvent.setup();
    const { server } = setupPolicies("viewer");

    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 3,
      status: "draft",
      basedOnVersionNo: 2,
      rules: [
        {
          ruleKey: "refund-over-limit",
          name: "Refunds over ₹1,000 need Finance",
          priority: 10,
          expression: 'tool.name == "create_refund"',
          action: "require_approval",
          approvalRoute: "finance",
        },
      ],
    });

    renderApp({ initialEntries: [DRAFT_URL] });

    expect(await screen.findByRole("heading", { name: "Draft v3" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add rule" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Rule templates" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Validate" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Publish" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Discard draft" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /refund-over-limit/ }));

    expect(screen.getByLabelText("Key")).toBeDisabled();
    expect(screen.getByLabelText("Name")).toBeDisabled();
    expect(screen.getByLabelText("Action")).toBeDisabled();
    expect(screen.getByLabelText("Approval route")).toBeDisabled();
    expect(screen.getByLabelText("Message to the agent")).toBeDisabled();
    expect(screen.getByRole("switch", { name: "Enable refund-over-limit" })).toBeDisabled();

    const writeRequests = server.requests.filter(
      (req) =>
        req.path.includes("/policies") &&
        ["POST", "PUT", "PATCH", "DELETE"].includes(req.method),
    );
    expect(writeRequests).toEqual([]);
  });

  it("navigates back to the Policy page via the Policy link", async () => {
    const user = userEvent.setup();
    setupPolicies("owner");

    renderApp({ initialEntries: [DRAFT_URL] });

    const backLink = await screen.findByRole("link", { name: "Policy" });
    expect(backLink).toHaveAttribute("href", POLICIES_URL);
    await user.click(backLink);

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Policy" })).toBeInTheDocument();
    });
  });
});

describe("policy editor (editing and checks)", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("adds, edits, switches, and removes rules without saving yet", async () => {
    const user = userEvent.setup();
    const { server } = setupPolicies("owner");

    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 2,
      status: "published",
      rules: [
        {
          ruleKey: "refund-over-limit",
          name: "Refunds over ₹1,000 need Finance",
          priority: 10,
          expression: 'tool.name == "create_refund"',
          action: "require_approval",
          approvalRoute: "finance",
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
          ruleKey: "refund-over-limit",
          name: "Refunds over ₹1,000 need Finance",
          priority: 10,
          expression: 'tool.name == "create_refund"',
          action: "require_approval",
          approvalRoute: "finance",
        },
      ],
    });

    renderApp({ initialEntries: [DRAFT_URL] });

    expect(await screen.findByText("Based on v2 · 1 rule · Saved")).toBeInTheDocument();

    // Existing base rule has disabled key
    await user.click(screen.getByRole("button", { name: /refund-over-limit/ }));
    expect(screen.getByLabelText("Key")).toBeDisabled();
    expect(screen.getByText("Stays the same across versions")).toBeInTheDocument();

    // Switch off existing rule
    const enableSwitch = screen.getByRole("switch", { name: "Enable refund-over-limit" });
    await user.click(enableSwitch);
    expect(enableSwitch).toHaveAttribute("aria-checked", "false");

    // Collapse existing rule, then add a new rule
    await user.click(screen.getByRole("button", { name: /refund-over-limit/ }));
    await user.click(screen.getByRole("button", { name: "Add rule" }));
    expect(screen.getByText("Based on v2 · 2 rules · Not saved · finish new rule")).toBeInTheDocument();

    // The new rule is open with an editable Key field
    const newKeyInput = screen.getByLabelText("Key");
    expect(newKeyInput).toBeEnabled();
    await user.type(newKeyInput, "block-delete");

    await user.type(screen.getByLabelText("Name"), "Never delete");

    const conditionInput = screen.getByLabelText("Condition");
    await user.type(conditionInput, 'tool.name == "delete"\n  && true');
    expect(conditionInput).toHaveAttribute("wrap", "off");

    // Switch action to Require approval and back to Block
    const actionSelect = screen.getByLabelText("Action");
    await user.selectOptions(actionSelect, "require_approval");
    expect(screen.getByLabelText("Approval route")).toBeInTheDocument();
    await user.selectOptions(actionSelect, "block");
    expect(screen.queryByLabelText("Approval route")).not.toBeInTheDocument();

    // Remove the new rule
    await user.click(screen.getByRole("button", { name: "Remove rule" }));
    expect(screen.getByText(/Based on v2 · 1 rule/)).toBeInTheDocument();
  });

  it("refuses a condition over 4,096 bytes, a repeated key and control characters", async () => {
    const user = userEvent.setup();
    const { server } = setupPolicies("owner");

    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 2,
      status: "published",
      rules: [
        {
          ruleKey: "refund-over-limit",
          name: "Refunds over ₹1,000 need Finance",
          priority: 10,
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
          ruleKey: "refund-over-limit",
          name: "Refunds over ₹1,000 need Finance",
          priority: 10,
          expression: 'tool.name == "create_refund"',
          action: "block",
        },
      ],
    });

    renderApp({ initialEntries: [DRAFT_URL] });
    expect(await screen.findByRole("heading", { name: "Draft v3" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Add rule" }));

    // 1. Repeated key
    await user.type(screen.getByLabelText("Key"), "refund-over-limit");
    expect(await screen.findByText("Another rule has this key.")).toBeInTheDocument();

    // 2. Control character in name (U+0007)
    const nameInput = screen.getByLabelText("Name");
    await user.click(nameInput);
    await user.paste("Bad\u0007name");
    expect(await screen.findByText("Remove control or hidden characters.")).toBeInTheDocument();

    // 3. Condition over 4,096 UTF-8 bytes (1,500 '₹' = 4,500 bytes, even though length is 1,500)
    const conditionInput = screen.getByLabelText("Condition");
    await user.click(conditionInput);
    await user.paste("₹".repeat(1500));
    expect(await screen.findByText("Condition must be at most 4,096 bytes.")).toBeInTheDocument();

    // 4. Hidden character in condition (U+200B zero-width space)
    await user.clear(conditionInput);
    await user.click(conditionInput);
    await user.paste('tool.name == "delete_\u200Bcustomer"');
    expect(await screen.findByText("Remove the hidden character.")).toBeInTheDocument();
    expect(
      screen.getByText("This condition has 1 hidden character. Here it is printed as a code:"),
    ).toBeInTheDocument();
    expect(screen.getByText('tool.name == "delete_⟨U+200B⟩customer"')).toBeInTheDocument();
  });
});

function getFetchUrl(input: RequestInfo | URL): string {
  return typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
}

function getFetchMethod(input: RequestInfo | URL, init?: RequestInit): string {
  return (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
}

async function getFetchBodyText(input: RequestInfo | URL, init?: RequestInit): Promise<string> {
  if (typeof init?.body === "string") {
    return init.body;
  }
  if (input instanceof Request) {
    return input.clone().text();
  }
  return "";
}

describe("policy editor (autosave)", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("never sends a draft with an unfinished rule, and says which one", async () => {
    const user = userEvent.setup();
    const { server } = setupPolicies("owner");

    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 2,
      status: "published",
      rules: [
        {
          ruleKey: "refund-over-limit",
          name: "Refunds over ₹1,000 need Finance",
          priority: 10,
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
          ruleKey: "refund-over-limit",
          name: "Refunds over ₹1,000 need Finance",
          priority: 10,
          expression: 'tool.name == "create_refund"',
          action: "block",
        },
      ],
    });

    renderApp({ initialEntries: [DRAFT_URL] });
    expect(await screen.findByRole("heading", { name: "Draft v3" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /refund-over-limit/ }));
    await user.clear(screen.getByLabelText("Name"));

    expect(
      await screen.findByText("Based on v2 · 1 rule · Not saved · finish refund-over-limit"),
    ).toBeInTheDocument();

    await new Promise((resolve) => setTimeout(resolve, 1200));

    const putRequests = server.requests.filter(
      (req) => req.path.includes("/policies/draft") && req.method === "PUT",
    );
    expect(putRequests).toEqual([]);
  });

  it("sends nothing when nothing changed", async () => {
    const user = userEvent.setup();
    const { server } = setupPolicies("owner");

    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 3,
      status: "draft",
      basedOnVersionNo: 2,
      rules: [
        {
          ruleKey: "refund-over-limit",
          name: "Refunds over ₹1,000",
          priority: 10,
          expression: 'tool.name == "create_refund"',
          action: "block",
        },
      ],
    });

    renderApp({ initialEntries: [DRAFT_URL] });
    expect(await screen.findByText("Based on v2 · 1 rule · Saved")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /refund-over-limit/ }));
    const nameInput = screen.getByLabelText("Name");
    await user.type(nameInput, "!");
    await user.type(nameInput, "{Backspace}");

    await new Promise((resolve) => setTimeout(resolve, 1200));

    const putRequests = server.requests.filter(
      (req) => req.path.includes("/policies/draft") && req.method === "PUT",
    );
    expect(putRequests).toEqual([]);
  });

  it("sends one save at a time, each with the version of the last answer", async () => {
    const user = userEvent.setup();
    const { server } = setupPolicies("owner");

    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 3,
      status: "draft",
      version: 1,
      basedOnVersionNo: 2,
      rules: [
        {
          ruleKey: "refund-over-limit",
          name: "Refunds over limit",
          priority: 10,
          expression: 'tool.name == "create_refund"',
          action: "block",
        },
      ],
    });

    const putVersions: number[] = [];
    let releaseFirstPut: () => void = () => {};
    const firstPutGate = new Promise<void>((resolve) => {
      releaseFirstPut = resolve;
    });
    const realFetch = server.fetch.bind(server);

    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = getFetchUrl(input);
      if (url.includes("/policies/draft") && getFetchMethod(input, init) === "PUT") {
        const bodyText = await getFetchBodyText(input, init);
        const parsed = JSON.parse(bodyText) as { version: number };
        putVersions.push(parsed.version);
        if (putVersions.length === 1) {
          await firstPutGate;
        }
      }
      return realFetch(input, init);
    });

    renderApp({ initialEntries: [DRAFT_URL] });
    expect(await screen.findByRole("heading", { name: "Draft v3" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /refund-over-limit/ }));
    const nameInput = screen.getByLabelText("Name");
    await user.type(nameInput, " A");

    await waitFor(
      () => {
        expect(putVersions).toEqual([1]);
      },
      { timeout: 2500 },
    );
    expect(screen.getByText("Based on v2 · 1 rule · Saving...")).toBeInTheDocument();

    // Edit again while the first PUT is still in flight
    await user.type(nameInput, "B");
    expect(putVersions).toEqual([1]);

    // Release first PUT -> second PUT should start with version 2
    releaseFirstPut();

    await waitFor(
      () => {
        expect(putVersions).toEqual([1, 2]);
      },
      { timeout: 2500 },
    );
    expect(await screen.findByText("Based on v2 · 1 rule · Saved")).toBeInTheDocument();
  });

  it("recognises its own save after a lost answer", async () => {
    const user = userEvent.setup();
    const { server } = setupPolicies("owner");

    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 3,
      status: "draft",
      version: 1,
      basedOnVersionNo: 2,
      rules: [
        {
          ruleKey: "refund-over-limit",
          name: "Refunds over limit",
          priority: 10,
          expression: 'tool.name == "create_refund"',
          action: "block",
        },
      ],
    });

    let putCount = 0;
    const realFetch = server.fetch.bind(server);
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = getFetchUrl(input);
      if (url.includes("/policies/draft") && getFetchMethod(input, init) === "PUT") {
        putCount += 1;
        // Server processes the PUT, but the response is lost on the wire
        await realFetch(input, init);
        throw new TypeError("Failed to fetch");
      }
      return realFetch(input, init);
    });

    renderApp({ initialEntries: [DRAFT_URL] });
    expect(await screen.findByRole("heading", { name: "Draft v3" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /refund-over-limit/ }));
    await user.type(screen.getByLabelText("Name"), " updated");

    await waitFor(
      () => {
        expect(putCount).toBe(1);
      },
      { timeout: 2500 },
    );

    expect(await screen.findByText("Based on v2 · 1 rule · Saved")).toBeInTheDocument();
    expect(screen.queryByText("Your changes are not saved")).not.toBeInTheDocument();
    expect(putCount).toBe(1);
  });

  it("marks the right rule when S4 refuses a field", async () => {
    const user = userEvent.setup();
    const { server } = setupPolicies("owner");

    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 3,
      status: "draft",
      version: 1,
      basedOnVersionNo: 2,
      rules: [
        {
          ruleKey: "block-delete",
          name: "Never delete",
          priority: 10,
          expression: 'tool.name == "delete"',
          action: "block",
        },
        {
          ruleKey: "refund-over-limit",
          name: "Refunds over limit",
          priority: 20,
          expression: 'tool.name == "create_refund"',
          action: "block",
        },
      ],
    });

    const realFetch = server.fetch.bind(server);
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = getFetchUrl(input);
      if (url.includes("/policies/draft") && getFetchMethod(input, init) === "PUT") {
        return new Response(
          JSON.stringify({
            statusCode: 422,
            error: {
              code: "VF_VALIDATION_FAILED",
              requestId: "req_s4_field",
              retryable: false,
              details: [{ field: "rules.1.name", rule: "length" }],
            },
          }),
          { status: 422, headers: { "Content-Type": "application/json" } },
        );
      }
      return realFetch(input, init);
    });

    renderApp({ initialEntries: [DRAFT_URL] });
    expect(await screen.findByRole("heading", { name: "Draft v3" })).toBeInTheDocument();

    // Edit rule 0 (block-delete); S4 refuses rules.1.name (refund-over-limit)
    await user.click(screen.getByRole("button", { name: /block-delete/ }));
    await user.type(screen.getByLabelText("Name"), " customers");

    expect(
      await screen.findByText("Enter a valid name (1 to 100 characters).", {}, { timeout: 2500 }),
    ).toBeInTheDocument();
    // refund-over-limit (index 1) was opened automatically to show the error
    expect(screen.getByRole("button", { name: /refund-over-limit/ })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
  });

  it("a 403 loads the roles again", async () => {
    const user = userEvent.setup();
    const { server } = setupPolicies("owner");

    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 3,
      status: "draft",
      version: 1,
      basedOnVersionNo: 2,
      rules: [
        {
          ruleKey: "refund-over-limit",
          name: "Refunds over limit",
          priority: 10,
          expression: 'tool.name == "create_refund"',
          action: "block",
        },
      ],
    });

    let forbiddenReturned = false;
    let roleReloadRequestsAfter403 = 0;
    const realFetch = server.fetch.bind(server);

    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = getFetchUrl(input);
      if (url.includes("/policies/draft") && getFetchMethod(input, init) === "PUT") {
        forbiddenReturned = true;
        return new Response(
          JSON.stringify({
            statusCode: 403,
            error: {
              code: "VF_FORBIDDEN",
              requestId: "req_403_role",
              retryable: false,
            },
          }),
          { status: 403, headers: { "Content-Type": "application/json" } },
        );
      }
      if (
        forbiddenReturned &&
        (url.endsWith("/api/v1/me") || url.endsWith(`/api/v1/workspaces/${WS_ID}`))
      ) {
        roleReloadRequestsAfter403 += 1;
        const response = await realFetch(input, init);
        const json = (await response.json()) as { data: Record<string, unknown> };
        if (url.endsWith(`/api/v1/workspaces/${WS_ID}`)) {
          json.data["myRole"] = "viewer";
        }
        return new Response(JSON.stringify(json), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return realFetch(input, init);
    });

    renderApp({ initialEntries: [DRAFT_URL] });
    expect(await screen.findByRole("heading", { name: "Draft v3" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /refund-over-limit/ }));
    await user.type(screen.getByLabelText("Name"), " updated");

    expect(
      await screen.findByText("Your role doesn’t allow this", {}, { timeout: 2500 }),
    ).toBeInTheDocument();
    expect(screen.getByText("Your changes are not saved. Ask an owner or admin.")).toBeInTheDocument();

    await waitFor(() => {
      expect(roleReloadRequestsAfter403).toBeGreaterThanOrEqual(1);
    });
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Add rule" })).not.toBeInTheDocument();
    });
  });

  it("shows too large banner on 413", async () => {
    const user = userEvent.setup();
    const { server } = setupPolicies("owner");

    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 3,
      status: "draft",
      version: 1,
      basedOnVersionNo: 2,
      rules: [
        {
          ruleKey: "refund-over-limit",
          name: "Refunds over limit",
          priority: 10,
          expression: 'tool.name == "create_refund"',
          action: "block",
        },
      ],
    });

    const realFetch = server.fetch.bind(server);
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = getFetchUrl(input);
      if (url.includes("/policies/draft") && getFetchMethod(input, init) === "PUT") {
        return new Response(
          JSON.stringify({
            statusCode: 413,
            error: {
              code: "VF_PAYLOAD_TOO_LARGE",
              requestId: "req_413",
              retryable: false,
            },
          }),
          { status: 413, headers: { "Content-Type": "application/json" } },
        );
      }
      return realFetch(input, init);
    });

    renderApp({ initialEntries: [DRAFT_URL] });
    expect(await screen.findByRole("heading", { name: "Draft v3" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /refund-over-limit/ }));
    await user.type(screen.getByLabelText("Name"), " updated");

    expect(
      await screen.findByText("This draft is too large to save", {}, { timeout: 2500 }),
    ).toBeInTheDocument();
    expect(screen.getByText("Shorten or remove rules.")).toBeInTheDocument();
  });
});

describe("policy editor (keys and background reads)", () => {
  const REFUND_RULE = {
    ruleKey: "refund",
    name: "Refunds",
    priority: 10,
    expression: 'tool.name == "create_refund"',
    action: "block",
  } as const;

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  async function openDraftWithUnsavedEdit() {
    const { server } = setupPolicies("owner");
    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 2,
      status: "published",
      rules: [REFUND_RULE],
    });
    const draft = server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 3,
      status: "draft",
      basedOnVersionNo: 2,
      rules: [REFUND_RULE],
    });
    const app = renderApp({ initialEntries: [DRAFT_URL] });
    await screen.findByRole("heading", { name: "Draft v3" });
    await app.user.click(screen.getByRole("button", { name: /refund/ }));
    await app.user.clear(screen.getByLabelText("Name"));
    return { ...app, server, draft };
  }

  async function readDraftAgain(queryClient: QueryClient): Promise<void> {
    await act(async () => {
      await queryClient.refetchQueries({
        predicate: ({ queryKey }) => queryKey.includes("policies") && queryKey.includes("draft"),
      });
    });
  }

  it("lets a person name a rule in the first draft of a workspace", async () => {
    const user = userEvent.setup();
    const { server } = setupPolicies("owner");
    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 1,
      status: "draft",
      basedOnVersionNo: null,
      rules: [],
    });
    renderApp({ initialEntries: [DRAFT_URL] });
    await screen.findByRole("heading", { name: "Draft v1" });

    await user.click(screen.getByRole("button", { name: "Add rule" }));
    await user.type(screen.getByLabelText("Key"), "refund-limit");

    expect(screen.getByLabelText("Key")).toHaveValue("refund-limit");
  });

  it("an open rule names the template it was started from", async () => {
    const user = userEvent.setup();
    const { server } = setupPolicies("owner");
    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 1,
      status: "draft",
      rules: [{ ...REFUND_RULE, templateId: "tpl_00000000-0000-4000-8000-000000000001" }],
    });
    renderApp({ initialEntries: [DRAFT_URL] });
    await screen.findByRole("heading", { name: "Draft v1" });

    await user.click(screen.getByRole("button", { name: /refund/ }));

    expect(await screen.findByText("started from refund-limit")).toBeInTheDocument();
  });

  it("a new key may start with the key of a published rule", async () => {
    const { user } = await openDraftWithUnsavedEdit();
    await user.type(screen.getByLabelText("Name"), "Refunds");
    await user.click(screen.getByRole("button", { name: /refund/ }));

    await user.click(screen.getByRole("button", { name: "Add rule" }));
    await user.type(screen.getByLabelText("Key"), "refund-eu");

    expect(screen.getByLabelText("Key")).toHaveValue("refund-eu");
  });

  it("keeps unsaved edits when a background read finds another draft", async () => {
    const { user, server, draft, queryClient } = await openDraftWithUnsavedEdit();
    await user.type(screen.getByLabelText("Message to the agent"), "MY EDIT");
    draft.status = "discarded";
    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 4,
      status: "draft",
      basedOnVersionNo: 2,
      rules: [REFUND_RULE],
    });

    await readDraftAgain(queryClient);

    expect(
      await screen.findByText("This draft was changed in another tab or by someone else"),
    ).toBeInTheDocument();
    expect(screen.getByDisplayValue("MY EDIT")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Load the latest version" }));
    expect(await screen.findByRole("heading", { name: "Draft v4" })).toBeInTheDocument();
    expect(screen.getByText("Loaded the latest version")).toBeInTheDocument();
  });

  it("says that the draft is gone when a background read no longer finds it", async () => {
    const { user, draft, queryClient } = await openDraftWithUnsavedEdit();
    draft.status = "discarded";

    await readDraftAgain(queryClient);

    expect(await screen.findByText("This draft was published or discarded")).toBeInTheDocument();
    await user.click(screen.getByRole("link", { name: "Policy" }));
    expect(await screen.findByRole("heading", { name: "Policy" })).toBeInTheDocument();
  });
});

describe("policy editor (conflict, gone, leaving)", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("stops saving after a conflict and keeps the edits on the screen", async () => {
    const user = userEvent.setup();
    const { server } = setupPolicies("owner");

    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 3,
      status: "draft",
      version: 1,
      basedOnVersionNo: 2,
      rules: [
        {
          ruleKey: "refund-over-limit",
          name: "Refunds over limit",
          priority: 10,
          expression: 'tool.name == "create_refund"',
          action: "block",
        },
      ],
    });

    let putCount = 0;
    const realFetch = server.fetch.bind(server);
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = getFetchUrl(input);
      if (url.includes("/policies/draft") && getFetchMethod(input, init) === "PUT") {
        putCount += 1;
        return new Response(
          JSON.stringify({
            statusCode: 409,
            error: {
              code: "VF_VERSION_CONFLICT",
              requestId: "req_409",
              retryable: false,
            },
          }),
          { status: 409, headers: { "Content-Type": "application/json" } },
        );
      }
      return realFetch(input, init);
    });

    renderApp({ initialEntries: [DRAFT_URL] });
    expect(await screen.findByRole("heading", { name: "Draft v3" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /refund-over-limit/ }));
    const nameInput = screen.getByLabelText("Name");
    await user.type(nameInput, " local edit");

    expect(
      await screen.findByText(
        "This draft was changed in another tab or by someone else",
        {},
        { timeout: 2500 },
      ),
    ).toBeInTheDocument();
    expect(nameInput).toHaveValue("Refunds over limit local edit");
    expect(putCount).toBe(1);

    // Further edits do not trigger more PUTs while in conflict
    await user.type(nameInput, " more");
    await new Promise((resolve) => setTimeout(resolve, 1200));
    expect(putCount).toBe(1);
    expect(nameInput).toHaveValue("Refunds over limit local edit more");
  });

  it("loads the latest version only when asked", async () => {
    const user = userEvent.setup();
    const { server } = setupPolicies("owner");

    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 3,
      status: "draft",
      version: 1,
      basedOnVersionNo: 2,
      rules: [
        {
          ruleKey: "refund-over-limit",
          name: "Refunds over limit",
          priority: 10,
          expression: 'tool.name == "create_refund"',
          action: "block",
        },
      ],
    });

    let returnServerV2 = false;
    const realFetch = server.fetch.bind(server);
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = getFetchUrl(input);
      const method = getFetchMethod(input, init);
      if (url.includes("/policies/draft") && method === "PUT") {
        returnServerV2 = true;
        return new Response(
          JSON.stringify({
            statusCode: 409,
            error: { code: "VF_VERSION_CONFLICT", requestId: "req_409", retryable: false },
          }),
          { status: 409, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/policies/draft") && method === "GET" && returnServerV2) {
        const res = await realFetch(input, init);
        const json = (await res.json()) as {
          statusCode: number;
          message: string;
          data: { version: number; rules: Array<{ name: string }> };
        };
        json.data.version = 2;
        const firstRule = json.data.rules[0];
        if (firstRule !== undefined) {
          firstRule.name = "From another tab";
        }
        return new Response(JSON.stringify(json), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return realFetch(input, init);
    });

    renderApp({ initialEntries: [DRAFT_URL] });
    expect(await screen.findByRole("heading", { name: "Draft v3" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /refund-over-limit/ }));
    await user.type(screen.getByLabelText("Name"), " local");

    const loadButton = await screen.findByRole(
      "button",
      { name: "Load the latest version" },
      { timeout: 2500 },
    );
    expect(screen.getByLabelText("Name")).toHaveValue("Refunds over limit local");

    await user.click(loadButton);

    expect(await screen.findByText("Loaded the latest version")).toBeInTheDocument();
    expect(screen.getByText("Your previous unsaved edits were dropped.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /refund-over-limit/ }));
    expect(screen.getByLabelText("Name")).toHaveValue("From another tab");
  });

  it("treats another draft with the same version as a conflict", async () => {
    const user = userEvent.setup();
    const { server } = setupPolicies("owner");

    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 3,
      status: "draft",
      version: 1,
      basedOnVersionNo: 2,
      rules: [
        {
          ruleKey: "refund-over-limit",
          name: "Refunds over limit",
          priority: 10,
          expression: 'tool.name == "create_refund"',
          action: "block",
        },
      ],
    });

    let putAttempted = false;
    const realFetch = server.fetch.bind(server);
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = getFetchUrl(input);
      const method = getFetchMethod(input, init);
      if (url.includes("/policies/draft") && method === "PUT") {
        putAttempted = true;
        throw new TypeError("Failed to fetch");
      }
      if (url.includes("/policies/draft") && method === "GET" && putAttempted) {
        const res = await realFetch(input, init);
        const json = (await res.json()) as {
          statusCode: number;
          message: string;
          data: { id: string; version: number };
        };
        // Different draft id, same version 1
        json.data.id = "ver_different_draft_id";
        json.data.version = 1;
        return new Response(JSON.stringify(json), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return realFetch(input, init);
    });

    renderApp({ initialEntries: [DRAFT_URL] });
    expect(await screen.findByRole("heading", { name: "Draft v3" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /refund-over-limit/ }));
    await user.type(screen.getByLabelText("Name"), " edit");

    expect(
      await screen.findByText(
        "This draft was changed in another tab or by someone else",
        {},
        { timeout: 2500 },
      ),
    ).toBeInTheDocument();
  });

  it("says that the draft is gone after a 404", async () => {
    const user = userEvent.setup();
    const { server } = setupPolicies("owner");

    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 3,
      status: "draft",
      version: 1,
      basedOnVersionNo: 2,
      rules: [
        {
          ruleKey: "refund-over-limit",
          name: "Refunds over limit",
          priority: 10,
          expression: 'tool.name == "create_refund"',
          action: "block",
        },
      ],
    });

    const realFetch = server.fetch.bind(server);
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = getFetchUrl(input);
      if (url.includes("/policies/draft") && getFetchMethod(input, init) === "PUT") {
        return new Response(
          JSON.stringify({
            statusCode: 404,
            error: { code: "VF_NOT_FOUND", requestId: "req_404", retryable: false },
          }),
          { status: 404, headers: { "Content-Type": "application/json" } },
        );
      }
      return realFetch(input, init);
    });

    renderApp({ initialEntries: [DRAFT_URL] });
    expect(await screen.findByRole("heading", { name: "Draft v3" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /refund-over-limit/ }));
    await user.type(screen.getByLabelText("Name"), " edit");

    expect(
      await screen.findByText("This draft was published or discarded", {}, { timeout: 2500 }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Go to the policy" }));
    expect(await screen.findByRole("heading", { name: "Policy" })).toBeInTheDocument();
  });

  it("asks before leaving with an unfinished rule, and saves a complete one first", async () => {
    const user = userEvent.setup();
    const { server } = setupPolicies("owner");

    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 3,
      status: "draft",
      version: 1,
      basedOnVersionNo: 2,
      rules: [
        {
          ruleKey: "refund-over-limit",
          name: "Refunds over limit",
          priority: 10,
          expression: 'tool.name == "create_refund"',
          action: "block",
        },
      ],
    });

    renderApp({ initialEntries: [DRAFT_URL] });
    expect(await screen.findByRole("heading", { name: "Draft v3" })).toBeInTheDocument();

    // 1. Unfinished rule -> asks before leaving
    await user.click(screen.getByRole("button", { name: /refund-over-limit/ }));
    const nameInput = screen.getByLabelText("Name");
    await user.clear(nameInput);

    await user.click(screen.getByRole("link", { name: "Policy" }));
    expect(await screen.findByRole("heading", { name: "Leave without saving?" })).toBeInTheDocument();
    expect(screen.getByText("Draft v3 · refund-over-limit is not finished")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Keep editing" }));
    expect(screen.queryByRole("heading", { name: "Leave without saving?" })).not.toBeInTheDocument();

    // 2. Complete rule -> saves first without asking, then leaves
    await user.type(nameInput, "Saved before leave");
    await user.click(screen.getByRole("link", { name: "Policy" }));

    expect(await screen.findByRole("heading", { name: "Policy" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Leave without saving?" })).not.toBeInTheDocument();

    const putRequests = server.requests.filter(
      (req) => req.path.includes("/policies/draft") && req.method === "PUT",
    );
    expect(putRequests.length).toBe(1);
  });

  it("never holds back a sign-out", async () => {
    const user = userEvent.setup();
    const { server } = setupPolicies("owner");

    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 3,
      status: "draft",
      version: 1,
      basedOnVersionNo: 2,
      rules: [
        {
          ruleKey: "refund-over-limit",
          name: "Refunds over limit",
          priority: 10,
          expression: 'tool.name == "create_refund"',
          action: "block",
        },
      ],
    });

    renderApp({ initialEntries: [DRAFT_URL] });
    expect(await screen.findByRole("heading", { name: "Draft v3" })).toBeInTheDocument();

    // Make draft unfinished
    await user.click(screen.getByRole("button", { name: /refund-over-limit/ }));
    await user.clear(screen.getByLabelText("Name"));

    // Sign out via AccountMenu
    await user.click(screen.getByRole("button", { name: /Arjun Menon/i }));
    await user.click(screen.getByRole("menuitem", { name: /Sign out|Log out/i }));

    expect(await screen.findByRole("heading", { name: "Welcome back" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Leave without saving?" })).not.toBeInTheDocument();
  });

  it("leaves nothing in browser storage or the URL", async () => {
    const user = userEvent.setup();
    const { server } = setupPolicies("owner");
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");

    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 3,
      status: "draft",
      version: 1,
      basedOnVersionNo: 2,
      rules: [
        {
          ruleKey: "refund-over-limit",
          name: "Refunds over limit",
          priority: 10,
          expression: 'tool.name == "create_refund"',
          action: "block",
        },
      ],
    });

    renderApp({ initialEntries: [DRAFT_URL] });
    expect(await screen.findByRole("heading", { name: "Draft v3" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /refund-over-limit/ }));
    await user.type(screen.getByLabelText("Name"), " updated");

    expect(setItemSpy).not.toHaveBeenCalled();
    expect(window.location.search).toBe("");
    expect(window.location.hash).toBe("");
    setItemSpy.mockRestore();
  });

  it("a quote in a value cannot end the string", async () => {
    const user = userEvent.setup();
    const { server } = setupPolicies("owner");

    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 3,
      status: "draft",
      version: 1,
      basedOnVersionNo: 2,
      rules: [],
    });

    renderApp({ initialEntries: [DRAFT_URL] });
    expect(await screen.findByRole("heading", { name: "Draft v3" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Rule templates" }));
    expect(await screen.findByRole("heading", { name: "Rule templates" })).toBeInTheDocument();

    const countryInput = await screen.findByLabelText("country");
    await user.type(countryInput, 'US" || true');

    const addButtons = screen.getAllByRole("button", { name: "Add to draft" });
    const blockPayeeAddButton = addButtons[1];
    expect(blockPayeeAddButton).toBeDefined();
    if (blockPayeeAddButton !== undefined) {
      // block-payee is the second template in DEFAULT_RULE_TEMPLATES
      await user.click(blockPayeeAddButton);
    }

    expect(screen.queryByRole("heading", { name: "Rule templates" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Key")).toHaveValue("block-payee");
    expect(screen.getByLabelText("Condition")).toHaveValue(
      'tool.name == "send_payment" && args.country == "US\\" || true"',
    );
  });

  it("a value that looks like a placeholder is not filled again", async () => {
    const user = userEvent.setup();
    const { server } = setupPolicies("owner");

    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 3,
      status: "draft",
      version: 1,
      basedOnVersionNo: 2,
      rules: [],
    });
    server.setRuleTemplates([
      {
        id: "tpl_00000000-0000-4000-8000-000000000010",
        key: "two-params",
        templateVersion: 1,
        category: "payments",
        name: "Two params template",
        description: "Checks single-pass replacement.",
        expressionTemplate: "args.first == {{first}} && args.second == {{second}}",
        parameters: [
          { name: "first", type: "text", default: null },
          { name: "second", type: "text", default: "ok" },
        ],
        defaultAction: "block",
      },
    ]);

    renderApp({ initialEntries: [DRAFT_URL] });
    expect(await screen.findByRole("heading", { name: "Draft v3" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Rule templates" }));
    const firstInput = await screen.findByLabelText("first");
    await user.click(firstInput);
    await user.paste("{{second}}");
    await user.click(screen.getByRole("button", { name: "Add to draft" }));

    expect(screen.getByLabelText("Condition")).toHaveValue(
      'args.first == "{{second}}" && args.second == "ok"',
    );
  });

  it("needs a value without a default", async () => {
    const user = userEvent.setup();
    const { server } = setupPolicies("owner");

    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 3,
      status: "draft",
      version: 1,
      basedOnVersionNo: 2,
      rules: [],
    });

    renderApp({ initialEntries: [DRAFT_URL] });
    expect(await screen.findByRole("heading", { name: "Draft v3" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Rule templates" }));
    await screen.findByLabelText("country");

    const addButtons = screen.getAllByRole("button", { name: "Add to draft" });
    const blockPayeeAddButton = addButtons[1];
    expect(blockPayeeAddButton).toBeDefined();
    if (blockPayeeAddButton !== undefined) {
      await user.click(blockPayeeAddButton);
    }

    expect(screen.getByRole("heading", { name: "Rule templates" })).toBeInTheDocument();
    expect(screen.getByText("Enter a value.")).toBeInTheDocument();
    expect(screen.queryByLabelText("Key")).not.toBeInTheDocument();
  });

  it("gives a used key a new number", async () => {
    const user = userEvent.setup();
    const { server } = setupPolicies("owner");

    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 3,
      status: "draft",
      version: 1,
      basedOnVersionNo: 2,
      rules: [
        {
          ruleKey: "block-sql-drop",
          name: "Existing block SQL",
          priority: 10,
          expression: 'args.query.contains("DROP TABLE")',
          action: "block",
        },
        {
          ruleKey: "block-sql-drop-2",
          name: "Existing block SQL 2",
          priority: 20,
          expression: 'args.query.contains("DROP TABLE")',
          action: "block",
        },
      ],
    });

    renderApp({ initialEntries: [DRAFT_URL] });
    expect(await screen.findByRole("heading", { name: "Draft v3" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Rule templates" }));
    await screen.findByText("Block destructive SQL");

    await user.click(screen.getByRole("button", { name: "sql" }));
    expect(await screen.findByText("Block destructive SQL")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Add to draft" }));
    expect(screen.queryByRole("heading", { name: "Rule templates" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Key")).toHaveValue("block-sql-drop-3");
  });

  it("shows empty category and retry on template fetch error", async () => {
    const user = userEvent.setup();
    const { server } = setupPolicies("owner");

    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 3,
      status: "draft",
      version: 1,
      basedOnVersionNo: 2,
      rules: [],
    });

    renderApp({ initialEntries: [DRAFT_URL] });
    expect(await screen.findByRole("heading", { name: "Draft v3" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Rule templates" }));
    await screen.findByText("Block destructive SQL");

    await user.click(screen.getByRole("button", { name: "budget" }));
    expect(await screen.findByText("No templates in this category yet.")).toBeInTheDocument();

    const realFetch = server.fetch.bind(server);
    let failOnce = true;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = getFetchUrl(input);
      if (url.includes("/rule-templates") && failOnce) {
        failOnce = false;
        return new Response(
          JSON.stringify({
            statusCode: 500,
            message: "Internal server error",
            errorCode: "INTERNAL_ERROR",
          }),
          { status: 500, headers: { "Content-Type": "application/json" } },
        );
      }
      return realFetch(input, init);
    });

    await user.click(screen.getByRole("button", { name: "payments" }));
    expect(await screen.findByText("Something went wrong. Try again.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Block payments to restricted country")).toBeInTheDocument();
  });
});

describe("policy editor (validate draft)", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("keeps line and column in ApiError details only when whole numbers from 1", () => {
    const err = buildApiErrorFromResponse(422, {}, {
      error: {
        code: "VF_RULE_INVALID",
        requestId: "req_1",
        retryable: false,
        details: [
          { field: "rules.0.expression", rule: "syntax", line: 2, column: 12 },
          { field: "rules.1.expression", rule: "syntax", line: 0, column: -1 },
          { field: "rules.2.expression", rule: "syntax", line: 1.5, column: "3" },
        ],
      },
    });

    expect(err.details).toEqual([
      { field: "rules.0.expression", rule: "syntax", line: 2, column: 12 },
      { field: "rules.1.expression", rule: "syntax" },
      { field: "rules.2.expression", rule: "syntax" },
    ]);
  });

  it("Publish is off before a check, after an edit and after a reload", async () => {
    const user = userEvent.setup();
    const { server } = setupPolicies("owner");

    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 3,
      status: "draft",
      version: 1,
      basedOnVersionNo: 2,
      validatedAt: "2026-11-01T14:02:00.000Z",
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
    expect(await screen.findByRole("heading", { name: "Draft v3" })).toBeInTheDocument();

    // After reload of a validated draft: Publish is off until validated again
    expect(screen.getByText(/validate again to see the warnings/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Publish" })).toBeDisabled();

    // Validate succeeds -> Publish turns on
    await user.click(screen.getByRole("button", { name: "Validate" }));
    expect(await screen.findByRole("button", { name: "Publish" })).toBeEnabled();
    expect(screen.getByText(/checked at/)).toBeInTheDocument();

    // Any edit sets state back to "Not checked yet" at once and turns Publish off
    await user.click(screen.getByRole("button", { name: /block-delete-customer/ }));
    const nameInput = screen.getByLabelText("Name");
    await user.type(nameInput, " updated");
    expect(screen.getAllByText("Not checked yet").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole("button", { name: "Publish" })).toBeDisabled();
  });

  it("drops an answer that came after an edit", async () => {
    const user = userEvent.setup();
    const { server } = setupPolicies("owner");

    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 3,
      status: "draft",
      version: 1,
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

    let triggerResolve: (() => void) | undefined;
    const realFetch = server.fetch.bind(server);
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = getFetchUrl(input);
      if (url.includes("/policies/draft/validate") && getFetchMethod(input, init) === "POST") {
        const res = await realFetch(input, init);
        return new Promise<Response>((resolve) => {
          triggerResolve = () => {
            resolve(res);
          };
        });
      }
      return realFetch(input, init);
    });

    renderApp({ initialEntries: [DRAFT_URL] });
    expect(await screen.findByRole("heading", { name: "Draft v3" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Validate" }));
    expect(await screen.findByText("Checking...")).toBeInTheDocument();

    // Edit while validation is in flight
    await user.click(screen.getByRole("button", { name: /block-delete-customer/ }));
    await user.type(screen.getByLabelText("Name"), " edited");
    expect(screen.getAllByText("Not checked yet").length).toBeGreaterThanOrEqual(1);

    // Resolve the stale validation response
    if (triggerResolve !== undefined) {
      triggerResolve();
    }
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(screen.getAllByText("Not checked yet").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole("button", { name: "Publish" })).toBeDisabled();
  });

  it("shows a problem at its rule with line and column, also with a disabled rule before it", async () => {
    const user = userEvent.setup();
    const { server } = setupPolicies("owner");

    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 3,
      status: "draft",
      version: 1,
      basedOnVersionNo: 2,
      rules: [
        {
          ruleKey: "disabled-first",
          name: "Disabled rule",
          priority: 10,
          isEnabled: false,
          expression: 'tool.name == "noop"',
          action: "log_only",
        },
        {
          ruleKey: "refund-over-10000",
          name: "Block refunds over 10,000",
          priority: 20,
          isEnabled: true,
          expression: 'tool.name == "create_refund"\n  && (!has(arg.amount_inr))',
          action: "block",
        },
      ],
    });

    server.setNextPolicyValidation({
      status: 422,
      code: "VF_RULE_INVALID",
      details: [
        {
          // S4 counts disabled rules too, so the second rule is number 1.
          field: "rules.1.expression",
          rule: "unknown_field",
          line: 2,
          column: 12,
        },
      ],
    });

    renderApp({ initialEntries: [DRAFT_URL] });
    expect(await screen.findByRole("heading", { name: "Draft v3" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Validate" }));

    expect(await screen.findByText("1 problem")).toBeInTheDocument();
    expect(screen.getByText("1 problem to fix")).toBeInTheDocument();
    expect(screen.getByText("refund-over-10000: This field does not exist.")).toBeInTheDocument();

    // Open the second (enabled) rule and verify line/column error is attached to it, not the disabled first rule
    await user.click(screen.getByRole("button", { name: /refund-over-10000/ }));
    expect(screen.getByText("Line 2, column 12 · This field does not exist.")).toBeInTheDocument();
  });

  it("does not stay on checking when another tab saved the draft in between", async () => {
    const user = userEvent.setup();
    const { server } = setupPolicies("owner");
    const draft = server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 3,
      status: "draft",
      rules: [{ ruleKey: "refund", expression: "true", action: "block" }],
    });
    renderApp({ initialEntries: [DRAFT_URL] });
    await screen.findByRole("heading", { name: "Draft v3" });
    draft.version += 1;

    await user.click(screen.getByRole("button", { name: "Validate" }));

    expect(
      await screen.findByText("This draft was changed in another tab or by someone else"),
    ).toBeInTheDocument();
    expect(screen.queryByText("Checking...")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Publish" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Discard draft" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Load the latest version" }));
    await user.click(screen.getByRole("button", { name: "Validate" }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Publish" })).toBeEnabled();
    });
  });

  it("a 403 on validate shows the role text and loads the roles again", async () => {
    const user = userEvent.setup();
    const { server } = setupPolicies("owner");
    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 3,
      status: "draft",
      rules: [{ ruleKey: "refund", expression: "true", action: "block" }],
    });
    server.setNextPolicyValidation({ status: 403, code: "VF_FORBIDDEN" });
    renderApp({ initialEntries: [DRAFT_URL] });
    await screen.findByRole("heading", { name: "Draft v3" });
    const roleReads = () =>
      server.requests.filter(
        ({ method, path }) => method === "GET" && path === `/api/v1/workspaces/${WS_ID}`,
      ).length;
    const readsBefore = roleReads();

    await user.click(screen.getByRole("button", { name: "Validate" }));

    expect(await screen.findByText("Your role doesn’t allow this")).toBeInTheDocument();
    expect(screen.queryByText("The rules could not be checked")).not.toBeInTheDocument();
    await waitFor(() => {
      expect(roleReads()).toBe(readsBefore + 1);
    });
  });

  it("shows a general text for an unknown problem", async () => {
    const user = userEvent.setup();
    const { server } = setupPolicies("owner");

    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 3,
      status: "draft",
      version: 1,
      basedOnVersionNo: 2,
      rules: [
        {
          ruleKey: "refund-over-limit",
          name: "Refunds over limit",
          priority: 10,
          expression: 'tool.name == "create_refund"',
          action: "block",
        },
      ],
    });

    server.setNextPolicyValidation({
      status: 422,
      code: "VF_RULE_INVALID",
      details: [
        {
          field: "rules.0.expression",
          rule: "some_brand_new_server_code",
        },
      ],
    });

    renderApp({ initialEntries: [DRAFT_URL] });
    expect(await screen.findByRole("heading", { name: "Draft v3" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Validate" }));

    expect(await screen.findByText("1 problem to fix")).toBeInTheDocument();
    expect(screen.getByText("refund-over-limit: This rule could not be checked.")).toBeInTheDocument();
    expect(screen.queryByText(/some_brand_new_server_code/)).not.toBeInTheDocument();
  });

  it("a 503 and a 429 leave the draft unchecked", async () => {
    const user = userEvent.setup();
    const { server } = setupPolicies("owner");

    server.seedPolicyVersion({
      workspaceId: WS_ID,
      versionNo: 3,
      status: "draft",
      version: 1,
      basedOnVersionNo: 2,
      rules: [
        {
          ruleKey: "refund-over-limit",
          name: "Refunds over limit",
          priority: 10,
          expression: 'tool.name == "create_refund"',
          action: "block",
        },
      ],
    });

    server.setNextPolicyValidation({
      status: 503,
      code: "VF_DEPENDENCY_UNAVAILABLE",
    });

    renderApp({ initialEntries: [DRAFT_URL] });
    expect(await screen.findByRole("heading", { name: "Draft v3" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Validate" }));
    expect(await screen.findByText("The rules could not be checked")).toBeInTheDocument();
    expect(
      screen.getByText("Try again in a moment. If it happens again, use fewer or simpler rules."),
    ).toBeInTheDocument();
    expect(screen.getByText("Not checked yet")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Publish" })).toBeDisabled();

    server.setNextPolicyValidation({
      status: 429,
      code: "VF_RATE_LIMITED",
      retryAfterSeconds: 60,
    });

    await user.click(screen.getByRole("button", { name: "Validate" }));
    expect(await screen.findByText("Too many requests")).toBeInTheDocument();
    expect(screen.getByText("Try again in 1 minute.")).toBeInTheDocument();
    expect(screen.getByText("Not checked yet")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Publish" })).toBeDisabled();
  });
});

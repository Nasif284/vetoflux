import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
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

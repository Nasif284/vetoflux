import { screen, waitFor, within } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FakeAgentRecord, FakeUpstreamRecord } from "../fakes/fake-api-server.ts";
import { renderApp } from "../support/render-app.tsx";
import {
  button,
  createGate,
  errorResponse,
  expectAlert,
  intercept,
  type Role,
  seedTool,
  setupTools,
  type IToolsWorld,
  WORKSPACE_API,
  WS_ID,
} from "../support/tools-kit.tsx";

const NOTES = {
  name: "local-notes",
  kind: "mcp_local",
  baseUrl: null,
  transport: "stdio",
  authType: "none",
} as const;
const OPENAI = {
  name: "openai",
  kind: "llm_provider",
  provider: "openai",
  transport: null,
} as const;
const FILTER = "Filter tools";

interface IGrantsWorld extends IToolsWorld {
  readonly agent: FakeAgentRecord;
}

function setupGrants(role: Role = "owner"): IGrantsWorld {
  const world = setupTools(role);
  return { ...world, agent: world.server.seedAgent(WS_ID, { name: "support-bot" }) };
}

function seedTools(world: IGrantsWorld, names: readonly string[]): void {
  for (const name of names) {
    seedTool(world, { name, approved: 1 });
  }
}

function numberedTools(count: number): string[] {
  return Array.from({ length: count }, (_, index) => `tool_${String(index + 1).padStart(3, "0")}`);
}

async function openGrants({ agent }: IGrantsWorld): Promise<UserEvent> {
  const { user } = renderApp({ initialEntries: [`/w/acme-pay/agents/${agent.id}?tab=grants`] });
  await screen.findByRole("heading", { name: "What this agent can reach" });
  return user;
}

async function openAdd(world: IGrantsWorld, upstream: FakeUpstreamRecord) {
  const user = await openGrants(world);
  await waitFor(() => {
    expect(button("Add grant")).toBeEnabled();
  });
  await user.click(button("Add grant"));
  const drawer = await screen.findByRole("dialog", { name: "Add a grant" });
  await user.selectOptions(within(drawer).getByLabelText("Upstream"), upstream.id);
  expect(drawer).toHaveAccessibleName(`Grant for ${upstream.name}`);
  return { user, drawer };
}

async function openEdit(world: IGrantsWorld, name = "acme-commerce") {
  const user = await openGrants(world);
  const edit = await screen.findByRole("button", { name: `Edit the grant for ${name}` });
  await waitFor(() => {
    expect(edit).toBeEnabled();
  });
  await user.click(edit);
  const drawer = await screen.findByRole("dialog", { name: `Grant for ${name}` });
  return { user, drawer };
}

function save(drawer: HTMLElement): HTMLElement {
  return button("Save grant", drawer);
}

function tick(drawer: HTMLElement, name: string): HTMLElement {
  return within(drawer).getByRole("checkbox", { name });
}

function grantBodies({ server }: IGrantsWorld, method = "PUT"): unknown[] {
  return server.requests
    .filter((req) => req.method === method && req.path.includes("/grants/"))
    .map((req) => req.body);
}

async function expectClosed(): Promise<void> {
  await waitFor(() => {
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
}

function isGrantWrite(method: string, url: URL): boolean {
  return method === "PUT" && url.pathname.includes("/grants/");
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("grants: list", () => {
  it("shows what each grant allows, and the number of grants on the tab", async () => {
    const world = setupGrants();
    const { server, agent, upstream } = world;
    seedTools(world, ["list_orders", "get_customer"]);
    server.seedGrant(agent, upstream, {
      toolScope: "listed",
      allowedToolNames: ["list_orders", "get_customer"],
    });
    server.seedGrant(agent, server.seedUpstream(WS_ID, NOTES));
    server.seedGrant(agent, server.seedUpstream(WS_ID, OPENAI), { maxOutputTokens: 4096 });
    await openGrants(world);

    expect(screen.getByRole("tab", { name: /^Grants ?3$/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    const remote = screen.getByRole("row", { name: /acme-commerce/ });
    expect(remote).toHaveTextContent("2 tools");
    expect(remote).toHaveTextContent("list_orders, get_customer");
    expect(await within(remote).findByText("MCP server")).toBeVisible();
    const local = screen.getByRole("row", { name: /local-notes/ });
    expect(local).toHaveTextContent("All toolsIncluding tools added later");
    const provider = screen.getByRole("row", { name: /openai/ });
    expect(provider).toHaveTextContent("Every model of this providerUp to 4,096 output tokens");
  });

  it("without a grant, says that the agent can't reach any upstream", async () => {
    await openGrants(setupGrants());

    expect(screen.getByText("No grants yet")).toBeVisible();
    expect(screen.getByText("Without a grant this agent can't reach any upstream.")).toBeVisible();
    expect(screen.getAllByRole("button", { name: "Add grant" })).toHaveLength(1);
  });

  it("while the upstreams load Edit is disabled, and a failed load offers Retry", async () => {
    const world = setupGrants();
    world.server.seedGrant(world.agent, world.upstream);
    const gate = createGate();
    let failing = true;
    intercept(
      world.server,
      (method, url) => method === "GET" && url.pathname.endsWith("/upstreams"),
      async (forward) => {
        await gate.wait;
        return failing ? errorResponse(500, "VF_INTERNAL") : forward();
      },
    );
    const user = await openGrants(world);
    const edit = screen.getByRole("button", { name: "Edit the grant for acme-commerce" });
    expect(edit).toBeDisabled();

    gate.open();
    expect(await screen.findByText("Could not load upstreams")).toBeVisible();
    expect(edit).toBeDisabled();
    failing = false;
    await user.click(button("Retry"));
    await waitFor(() => {
      expect(edit).toBeEnabled();
    });
  });

  it("A30: removing a grant asks first, then the row is gone", async () => {
    const world = setupGrants();
    world.server.seedGrant(world.agent, world.upstream);
    const user = await openGrants(world);

    await user.click(button("Remove the grant for acme-commerce"));
    const dialog = await screen.findByRole("dialog", {
      name: "Remove the grant for acme-commerce?",
    });
    expect(dialog).toHaveTextContent(
      "support-bot can't reach acme-commerce once the change reaches the gateway.",
    );
    expect(grantBodies(world, "DELETE")).toHaveLength(0);
    await user.click(button("Remove grant", dialog));

    await expectClosed();
    expect(await screen.findByText("No grants yet")).toBeVisible();
    expect(world.upstream.grantedAgents).toHaveLength(0);
  });

  it("a grant that someone else removed first says so, and the list is up to date", async () => {
    const world = setupGrants();
    world.server.seedGrant(world.agent, world.upstream);
    const user = await openGrants(world);
    await user.click(button("Remove the grant for acme-commerce"));
    world.server.removeGrant(world.agent, world.upstream.id);
    await user.click(button("Remove grant", await screen.findByRole("dialog")));

    expect(await screen.findByText("This grant is already removed")).toBeVisible();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByText("No grants yet")).toBeVisible();
  });

  it("a lost answer to Remove never says that the grant is still there", async () => {
    const world = setupGrants();
    world.server.seedGrant(world.agent, world.upstream);
    intercept(
      world.server,
      (method) => method === "DELETE",
      () => Promise.reject(new TypeError("offline")),
    );
    const user = await openGrants(world);
    await user.click(button("Remove the grant for acme-commerce"));
    await user.click(button("Remove grant", await screen.findByRole("dialog")));

    await expectAlert("We lost the answer", /may be removed/);
  });

  it.each(["viewer", "approver"] as const)(
    "A31: a %s sees keys and grants without any write control",
    async (role) => {
      const world = setupGrants(role);
      world.server.seedAgentKey(world.agent);
      world.server.seedGrant(world.agent, world.upstream);
      const user = await openGrants(world);
      const row = screen.getByRole("row", { name: /acme-commerce/ });
      expect(await within(row).findByText("MCP server")).toBeVisible();
      expect(screen.queryByRole("button", { name: /grant/i })).not.toBeInTheDocument();

      await user.click(screen.getByRole("tab", { name: "Keys" }));
      expect(await screen.findByText(/^vf_live_/)).toBeVisible();
      expect(screen.queryByRole("button", { name: /revoke|create key/i })).not.toBeInTheDocument();
    },
  );

  it("an archived agent shows its grants without any write control", async () => {
    const world = setupGrants();
    world.server.seedGrant(world.agent, world.upstream);
    world.agent.archivedAt = "2026-12-20T10:00:00.000Z";
    await openGrants(world);

    expect(screen.getByRole("row", { name: /acme-commerce/ })).toBeVisible();
    expect(screen.queryByRole("button", { name: /grant/i })).not.toBeInTheDocument();
  });
});

describe("grants: drawer", () => {
  it("lists only upstreams without a grant, and says which are disabled", async () => {
    const world = setupGrants();
    const { server, agent, upstream } = world;
    server.seedGrant(agent, upstream);
    const notes = server.seedUpstream(WS_ID, { ...NOTES, status: "disabled" });
    server.seedUpstream(WS_ID, { name: "old", archivedAt: "2026-12-20T10:00:00.000Z" });
    const { drawer } = await openAdd(world, notes);

    const options = within(within(drawer).getByLabelText("Upstream")).getAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual([
      "Choose an upstream",
      "local-notes · Local MCP server · Disabled",
    ]);
  });

  it("with a grant for every upstream, says that there is none left to add", async () => {
    const world = setupGrants();
    world.server.seedGrant(world.agent, world.upstream);
    const user = await openGrants(world);
    await waitFor(() => {
      expect(button("Add grant")).toBeEnabled();
    });
    await user.click(button("Add grant"));

    const drawer = await screen.findByRole("dialog", { name: "Add a grant" });
    expect(drawer).toHaveTextContent("No upstream left to add");
    expect(save(drawer)).toBeDisabled();
  });

  it("editing locks the upstream", async () => {
    const world = setupGrants();
    world.server.seedGrant(world.agent, world.upstream);
    const { drawer } = await openEdit(world);

    expect(within(drawer).getByLabelText("Upstream")).toBeDisabled();
    expect(within(drawer).getByLabelText("Upstream")).toHaveValue("acme-commerce · MCP server");
  });

  it("takes the focus, keeps it inside, closes with Esc and gives the focus back", async () => {
    const world = setupGrants();
    world.server.seedGrant(world.agent, world.upstream);
    const { user, drawer } = await openEdit(world);
    expect(drawer).toContainElement(document.activeElement as HTMLElement);

    for (let press = 0; press < 12; press += 1) {
      await user.tab({ shift: press > 8 });
      expect(drawer).toContainElement(document.activeElement as HTMLElement);
    }
    await user.keyboard("{Escape}");
    await expectClosed();
    expect(button("Edit the grant for acme-commerce")).toHaveFocus();
  });

  it("Remove grant in the drawer asks first too", async () => {
    const world = setupGrants();
    world.server.seedGrant(world.agent, world.upstream);
    const { user, drawer } = await openEdit(world);
    await user.click(button("Remove grant", drawer));

    const dialog = await screen.findByRole("dialog", {
      name: "Remove the grant for acme-commerce?",
    });
    expect(grantBodies(world, "DELETE")).toHaveLength(0);
    await user.click(button("Remove grant", dialog));
    expect(await screen.findByText("No grants yet")).toBeVisible();
  });

  it("while the grant is being saved nothing closes the drawer or sends it twice", async () => {
    const world = setupGrants();
    const gate = createGate();
    intercept(world.server, isGrantWrite, async (forward) => {
      await gate.wait;
      return forward();
    });
    const { user, drawer } = await openAdd(world, world.server.seedUpstream(WS_ID, OPENAI));
    await user.click(save(drawer));
    await user.keyboard("{Escape}");
    expect(drawer).toBeVisible();
    expect(save(drawer)).toBeDisabled();
    expect(button("Cancel", drawer)).toBeDisabled();
    expect(within(drawer).getByLabelText("Max output tokens")).toBeDisabled();

    gate.open();
    await expectClosed();
    expect(grantBodies(world)).toHaveLength(1);
  });
});

describe("grants: local MCP server", () => {
  async function openNotes(world: IGrantsWorld) {
    const opened = await openAdd(world, world.server.seedUpstream(WS_ID, NOTES));
    const names = within(opened.drawer).getByLabelText("Tool names, one per line");
    return { ...opened, names };
  }

  it.each([
    ["a name with a space", "read_file\nrm -rf", "Line 2: use only letters, digits and _ . - /"],
    ["a name of 129 characters", "a".repeat(129), "Line 1: use at most 128 characters"],
    ["201 names", numberedTools(201).join("\n"), "A grant can list at most 200 tools."],
    ["no name", " \n", "Add at least one name, or choose All tools."],
    ["the same name twice", "read_file\n\nread_file ", "Line 3: read_file is already in the list"],
  ])("A27, A28: %s is refused beside the field, without a request", async (_case, text, copy) => {
    const world = setupGrants();
    const { user, drawer, names } = await openNotes(world);
    await user.click(names);
    await user.paste(text);
    await user.click(save(drawer));

    expect(await within(drawer).findByText(copy)).toBeVisible();
    expect(names).toBeInvalid();
    expect(names).toHaveAccessibleDescription(copy);
    expect(grantBodies(world)).toHaveLength(0);
  });

  it("A28: names are trimmed and empty lines dropped", async () => {
    const world = setupGrants();
    const { user, drawer, names } = await openNotes(world);
    await user.click(names);
    await user.paste("  read_file \n\n\tfiles/list.all-v2\r\n");
    expect(drawer).toHaveTextContent("2 names. Vetoflux can't list these tools");
    await user.click(save(drawer));

    await expectClosed();
    expect(grantBodies(world)).toEqual([
      { toolScope: "listed", allowedToolNames: ["read_file", "files/list.all-v2"] },
    ]);
    expect(screen.getByRole("row", { name: /local-notes/ })).toHaveTextContent(
      "read_file, files/list.all-v2",
    );
  });

  it("never asks the API for the tools of a local server", async () => {
    const world = setupGrants();
    const notes = world.server.seedUpstream(WS_ID, NOTES);
    await openAdd(world, notes);

    expect(world.server.requests.some((req) => req.path.includes(notes.id))).toBe(false);
  });
});

describe("grants: model provider", () => {
  it("A29: has no models field, and sends the scope with the output tokens", async () => {
    const world = setupGrants();
    const openai = world.server.seedUpstream(WS_ID, OPENAI);
    const { user, drawer } = await openAdd(world, openai);
    expect(drawer).toHaveTextContent("The agent can use every model of this provider.");
    expect(within(drawer).getAllByRole("textbox")).toHaveLength(1);
    expect(within(drawer).queryByRole("radio")).not.toBeInTheDocument();

    const tokens = within(drawer).getByLabelText("Max output tokens");
    for (const refused of ["0", "200001", "1.5"]) {
      await user.clear(tokens);
      await user.type(tokens, refused);
      await user.click(save(drawer));
      expect(tokens).toHaveAccessibleDescription("Use a whole number from 1 to 200,000");
    }
    expect(grantBodies(world)).toHaveLength(0);

    await user.clear(tokens);
    await user.type(tokens, "4096");
    await user.click(save(drawer));
    await expectClosed();
    expect(grantBodies(world)).toEqual([{ toolScope: "all", maxOutputTokens: 4096 }]);
  });

  it("an empty field removes the cap", async () => {
    const world = setupGrants();
    const openai = world.server.seedUpstream(WS_ID, OPENAI);
    world.server.seedGrant(world.agent, openai, { maxOutputTokens: 4096 });
    const { user, drawer } = await openEdit(world, "openai");
    const tokens = within(drawer).getByLabelText("Max output tokens");
    expect(tokens).toHaveValue("4096");
    await user.clear(tokens);
    await user.click(save(drawer));

    await expectClosed();
    expect(grantBodies(world)).toEqual([{ toolScope: "all", maxOutputTokens: null }]);
    expect(screen.getByRole("row", { name: /openai/ })).toHaveTextContent(
      "No cap on output tokens",
    );
  });
});

describe("grants: tool checklist", () => {
  it("A37: Save stays disabled until every page of tools is here", async () => {
    const world = setupGrants();
    seedTools(world, numberedTools(150));
    const gate = createGate();
    intercept(
      world.server,
      (_method, url) => url.pathname.endsWith("/tools") && url.searchParams.get("page") === "2",
      async (forward) => {
        await gate.wait;
        return forward();
      },
    );
    const { drawer } = await openAdd(world, world.upstream);
    expect(drawer).toHaveTextContent("Loading every tool. You can save when all of them are here.");
    expect(save(drawer)).toBeDisabled();
    expect(within(drawer).queryByRole("checkbox")).not.toBeInTheDocument();

    gate.open();
    await waitFor(() => {
      expect(within(drawer).getAllByRole("checkbox")).toHaveLength(150);
    });
    expect(save(drawer)).toBeEnabled();
  });

  it("A37: one failed page means an error and no Save, until Try again works", async () => {
    const world = setupGrants();
    seedTools(world, numberedTools(150));
    let failing = true;
    intercept(
      world.server,
      (_method, url) => url.pathname.endsWith("/tools") && url.searchParams.get("page") === "2",
      (forward) => (failing ? Promise.resolve(errorResponse(500, "VF_INTERNAL")) : forward()),
    );
    const { user, drawer } = await openAdd(world, world.upstream);

    expect(await within(drawer).findByText("Could not load every tool")).toBeVisible();
    expect(within(drawer).queryByRole("checkbox")).not.toBeInTheDocument();
    expect(save(drawer)).toBeDisabled();
    failing = false;
    await user.click(button("Try again", drawer));
    await waitFor(() => {
      expect(within(drawer).getAllByRole("checkbox")).toHaveLength(150);
    });
    expect(save(drawer)).toBeEnabled();
  });

  it("A37: a list with a tool missing between two pages counts as not loaded", async () => {
    const world = setupGrants();
    seedTools(world, numberedTools(150));
    intercept(
      world.server,
      (_method, url) => url.pathname.endsWith("/tools") && url.searchParams.get("page") === "2",
      async (forward) => {
        const body = (await (await forward()).json()) as { data: unknown[] };
        return Response.json({ ...body, data: body.data.slice(1) });
      },
    );
    const { drawer } = await openAdd(world, world.upstream);

    expect(await within(drawer).findByText("Could not load every tool")).toBeVisible();
    expect(save(drawer)).toBeDisabled();
  });

  it("A38: ticks that the filter hides, or on a later page, are still sent", async () => {
    const world = setupGrants();
    seedTools(world, numberedTools(250));
    const { user, drawer } = await openAdd(world, world.upstream);
    await user.click(await within(drawer).findByRole("checkbox", { name: "tool_001" }));
    await user.click(tick(drawer, "tool_240"));
    await user.type(within(drawer).getByLabelText(FILTER), "TOOL_11");

    expect(within(drawer).getAllByRole("checkbox")).toHaveLength(10);
    expect(drawer).toHaveTextContent("2 of 250 ticked · showing 10.");
    await user.click(tick(drawer, "tool_115"));
    await user.click(save(drawer));

    await expectClosed();
    expect(grantBodies(world)).toEqual([
      { toolScope: "listed", allowedToolNames: ["tool_001", "tool_240", "tool_115"] },
    ]);
  });

  it("Enter in the filter does not save the grant", async () => {
    const world = setupGrants();
    seedTools(world, ["list_orders"]);
    const { user, drawer } = await openAdd(world, world.upstream);
    await user.click(await within(drawer).findByRole("checkbox", { name: "list_orders" }));
    await user.type(within(drawer).getByLabelText(FILTER), "zzz{Enter}");

    expect(drawer).toHaveTextContent("No tool matches this filter");
    expect(drawer).toHaveTextContent("1 of 1 ticked · showing 0.");
    expect(grantBodies(world)).toHaveLength(0);
  });

  it("A39: a granted name that the server dropped is shown and blocks Save until unticked", async () => {
    const world = setupGrants();
    seedTools(world, ["list_orders"]);
    world.server.seedGrant(world.agent, world.upstream, {
      toolScope: "listed",
      allowedToolNames: ["list_orders", "export_orders"],
    });
    const { user, drawer } = await openEdit(world);
    const gone = await within(drawer).findByRole("group", { name: "No longer on the server" });
    const goneTick = within(gone).getByRole("checkbox", { name: "export_orders" });
    expect(goneTick).toBeChecked();
    expect(drawer).toHaveTextContent("Untick this tool to save the grant.");
    expect(drawer).toHaveTextContent("2 ticked · 1 of 1 on the server · showing 1.");
    expect(save(drawer)).toBeDisabled();

    await user.type(within(drawer).getByLabelText(FILTER), "list");
    expect(goneTick).toBeVisible();
    await user.click(goneTick);
    expect(goneTick).not.toBeChecked();
    await user.click(save(drawer));
    await expectClosed();
    expect(grantBodies(world)).toEqual([
      { toolScope: "listed", allowedToolNames: ["list_orders"] },
    ]);
  });

  it("A40: a tool that goes away before the save moves to that group after the 400", async () => {
    const world = setupGrants();
    seedTools(world, ["list_orders"]);
    const refund = seedTool(world, { name: "create_refund", approved: 1 });
    const { user, drawer } = await openAdd(world, world.upstream);
    await user.click(await within(drawer).findByRole("checkbox", { name: "list_orders" }));
    await user.click(tick(drawer, "create_refund"));
    refund.archived = true;
    await user.click(save(drawer));

    await expectAlert("The grant was not saved", /no longer on the server/i);
    const gone = within(drawer).getByRole("group", { name: "No longer on the server" });
    expect(within(gone).getByRole("checkbox", { name: "create_refund" })).toBeChecked();
    expect(tick(drawer, "list_orders")).toBeChecked();
    expect(save(drawer)).toBeDisabled();
  });

  it("no tick can change while the grant is being saved", async () => {
    const world = setupGrants();
    seedTools(world, ["list_orders"]);
    const gate = createGate();
    intercept(world.server, isGrantWrite, async (forward) => {
      await gate.wait;
      return forward();
    });
    const { user, drawer } = await openAdd(world, world.upstream);
    await user.click(await within(drawer).findByRole("checkbox", { name: "list_orders" }));
    await user.click(save(drawer));

    expect(tick(drawer, "list_orders")).toBeDisabled();
    for (const radio of within(drawer).getAllByRole("radio")) {
      expect(radio).toBeDisabled();
    }
    gate.open();
    await expectClosed();
  });

  it("a failed reload of the tools after a 400 blocks Save, although the old list is known", async () => {
    const world = setupGrants();
    seedTools(world, ["list_orders"]);
    const refund = seedTool(world, { name: "create_refund", approved: 1 });
    const { user, drawer } = await openAdd(world, world.upstream);
    await user.click(await within(drawer).findByRole("checkbox", { name: "create_refund" }));
    refund.archived = true;
    intercept(
      world.server,
      (method, url) => method === "GET" && url.pathname.endsWith("/tools"),
      () => Promise.resolve(errorResponse(400, "VF_INTERNAL")),
    );
    await user.click(save(drawer));

    expect(await within(drawer).findByText("Could not load every tool")).toBeVisible();
    expect(save(drawer)).toBeDisabled();
    expect(within(drawer).queryByRole("checkbox")).not.toBeInTheDocument();
  });

  it("A41: 201 ticked tools give an error and no request", async () => {
    const world = setupGrants();
    seedTools(world, numberedTools(201));
    world.server.seedGrant(world.agent, world.upstream, {
      toolScope: "listed",
      allowedToolNames: numberedTools(200),
    });
    const { user, drawer } = await openEdit(world);
    const last = await within(drawer).findByRole("checkbox", { name: "tool_201" });
    expect(save(drawer)).toBeEnabled();
    await user.click(last);

    await expectAlert("A grant can list at most 200 tools", "Untick some, or choose All tools.");
    expect(save(drawer)).toBeDisabled();
    await user.type(within(drawer).getByLabelText("Only the tools ticked below"), "{Enter}");
    expect(grantBodies(world)).toHaveLength(0);
  });

  it("no ticked tool gives an error and no request", async () => {
    const world = setupGrants();
    seedTools(world, ["list_orders"]);
    const { user, drawer } = await openAdd(world, world.upstream);
    await within(drawer).findByRole("checkbox", { name: "list_orders" });
    await user.click(save(drawer));

    expect(
      await within(drawer).findByText("Tick at least one tool, or choose All tools."),
    ).toBeVisible();
    expect(grantBodies(world)).toHaveLength(0);
  });

  it("A42: held and disabled tools carry their badge and can be ticked", async () => {
    const world = setupGrants();
    seedTool(world, { name: "fetch_url", labels: { readsUntrusted: true } });
    seedTool(world, { name: "send_email", approved: 1, disabled: true });
    const { user, drawer } = await openAdd(world, world.upstream);
    const held = await within(drawer).findByRole("checkbox", { name: "fetch_url" });
    expect(held).toHaveAccessibleDescription(/^Held/);
    expect(tick(drawer, "send_email")).toHaveAccessibleDescription(/^Disabled/);
    expect(drawer).toHaveTextContent(
      "Held tools can't be called until they are reviewed, even when ticked.",
    );

    await user.click(held);
    await user.click(tick(drawer, "send_email"));
    await user.click(save(drawer));
    await expectClosed();
    expect(grantBodies(world)).toEqual([
      { toolScope: "listed", allowedToolNames: ["fetch_url", "send_email"] },
    ]);
  });

  it("A43: all tools sends no names, even after some were ticked", async () => {
    const world = setupGrants();
    seedTools(world, ["list_orders", "get_customer"]);
    const { user, drawer } = await openAdd(world, world.upstream);
    await user.click(await within(drawer).findByRole("checkbox", { name: "list_orders" }));
    await user.click(within(drawer).getByLabelText("All tools, including tools added later"));
    expect(within(drawer).queryByRole("checkbox")).not.toBeInTheDocument();
    await user.click(save(drawer));

    await expectClosed();
    expect(grantBodies(world)).toEqual([{ toolScope: "all" }]);
  });

  it("an upstream without tools asks for a sync first, or for all tools", async () => {
    const world = setupGrants();
    const { user, drawer } = await openAdd(world, world.upstream);
    expect(await within(drawer).findByText("Sync this upstream first")).toBeVisible();
    expect(drawer).toHaveTextContent("support-bot · MCP server · no tools yet");
    expect(within(drawer).getByRole("link", { name: "Open upstream" })).toHaveAttribute(
      "href",
      `/w/acme-pay/upstreams/${world.upstream.id}`,
    );
    expect(save(drawer)).toBeDisabled();

    await user.click(within(drawer).getByLabelText("All tools, including tools added later"));
    await user.click(save(drawer));
    await expectClosed();
    expect(grantBodies(world)).toEqual([{ toolScope: "all" }]);
  });

  it("another upstream starts without the ticks of the first one", async () => {
    const world = setupGrants();
    seedTools(world, ["list_orders"]);
    const second = world.server.seedUpstream(WS_ID, { name: "acme-helpdesk" });
    seedTool(world, { name: "list_orders", approved: 1, upstreamId: second.id });
    const { user, drawer } = await openAdd(world, world.upstream);
    await user.click(await within(drawer).findByRole("checkbox", { name: "list_orders" }));
    await user.selectOptions(within(drawer).getByLabelText("Upstream"), second.id);

    await waitFor(() => {
      expect(tick(drawer, "list_orders")).not.toBeChecked();
    });
  });
});

describe("grants: refused and lost saves", () => {
  async function saveOneTool(world: IGrantsWorld) {
    const opened = await openAdd(world, world.upstream);
    await opened.user.click(
      await within(opened.drawer).findByRole("checkbox", { name: "list_orders" }),
    );
    await opened.user.click(save(opened.drawer));
    return opened;
  }

  function setupOneTool(): IGrantsWorld {
    const world = setupGrants();
    seedTools(world, ["list_orders"]);
    return world;
  }

  it("A44: a 409 for an active agent names the workspace limit and keeps the drawer filled", async () => {
    const world = setupOneTool();
    intercept(world.server, isGrantWrite, () => Promise.resolve(errorResponse(409, "VF_CONFLICT")));
    const { drawer } = await saveOneTool(world);

    await expectAlert(
      "The grant was not saved",
      "This workspace has reached its limit for grants or listed tools. Remove a grant, or allow all tools.",
    );
    expect(tick(drawer, "list_orders")).toBeChecked();
    expect(save(drawer)).toBeEnabled();
  });

  it("A44: a 409 for an agent that was just archived says so instead", async () => {
    const world = setupOneTool();
    intercept(world.server, isGrantWrite, (forward) => {
      world.agent.archivedAt = "2026-12-20T10:00:00.000Z";
      return forward();
    });
    const { drawer } = await saveOneTool(world);

    expect(await within(drawer).findByText("This agent is archived")).toBeVisible();
    expect(drawer).not.toHaveTextContent("reached its limit");
    expect(save(drawer)).toBeDisabled();
  });

  it("a 403 says that the role doesn't allow it", async () => {
    const world = setupOneTool();
    intercept(world.server, isGrantWrite, () =>
      Promise.resolve(errorResponse(403, "VF_FORBIDDEN")),
    );
    await saveOneTool(world);

    expect(await screen.findByText("Your role doesn't allow this")).toBeVisible();
  });

  it("a 404 says that the upstream is gone", async () => {
    const world = setupOneTool();
    intercept(world.server, isGrantWrite, (forward) => {
      world.upstream.archivedAt = "2026-12-20T10:00:00.000Z";
      return forward();
    });
    await saveOneTool(world);

    expect(await screen.findByText("This upstream no longer exists")).toBeVisible();
  });

  it("a lost answer never says that the grant was not saved", async () => {
    const world = setupOneTool();
    intercept(world.server, isGrantWrite, async (forward) => {
      await forward();
      throw new TypeError("offline");
    });
    const { drawer } = await saveOneTool(world);

    await expectAlert("We lost the answer", /may be saved/);
    expect(drawer).not.toHaveTextContent("was not saved");
    expect(tick(drawer, "list_orders")).toBeChecked();
  });

  it.each([502, 503, 504])("a %i from a proxy never says that it was not saved", async (status) => {
    const world = setupOneTool();
    intercept(world.server, isGrantWrite, async (forward) => {
      await forward();
      return new Response("<html>proxy error</html>", { status });
    });
    await saveOneTool(world);

    await expectAlert("We lost the answer", /may be saved/);
  });

  it("a 504 on Remove never says that the grant is still there", async () => {
    const world = setupOneTool();
    world.server.seedGrant(world.agent, world.upstream);
    intercept(
      world.server,
      (method) => method === "DELETE",
      () => Promise.resolve(new Response("", { status: 504 })),
    );
    const user = await openGrants(world);
    await user.click(button("Remove the grant for acme-commerce"));
    await user.click(button("Remove grant", await screen.findByRole("dialog")));

    await expectAlert("We lost the answer", /may be removed/);
  });

  it("a saved grant shows on the page of the upstream too", async () => {
    const world = setupOneTool();
    const { user } = await saveOneTool(world);
    await expectClosed();
    await user.click(button("Upstreams"));
    await user.click(await screen.findByRole("link", { name: "acme-commerce" }));

    expect(await screen.findByText("support-bot")).toBeVisible();
    expect(world.server.requests.some((req) => req.path === `${WORKSPACE_API}/upstreams`)).toBe(
      true,
    );
  });
});

describe("grants: changed by someone else", () => {
  const LISTED = "listed" as const;

  function isAgentRead(world: IGrantsWorld) {
    return (method: string, url: URL) =>
      method === "GET" && url.pathname.endsWith(`/agents/${world.agent.id}`);
  }

  function setupTwoTools(): IGrantsWorld {
    const world = setupGrants();
    seedTools(world, ["list_orders", "create_refund"]);
    world.server.seedGrant(world.agent, world.upstream, {
      toolScope: LISTED,
      allowedToolNames: ["list_orders", "create_refund"],
    });
    return world;
  }

  function takeRefundAway(world: IGrantsWorld): void {
    world.server.seedGrant(world.agent, world.upstream, {
      toolScope: LISTED,
      allowedToolNames: ["list_orders"],
    });
  }

  async function openOldPage(world: IGrantsWorld) {
    const user = await openGrants(world);
    const edit = await screen.findByRole("button", { name: "Edit the grant for acme-commerce" });
    await waitFor(() => {
      expect(edit).toBeEnabled();
    });
    return { user, edit };
  }

  it("Edit on a page left open starts from the access that the server has now", async () => {
    const world = setupTwoTools();
    const { user, edit } = await openOldPage(world);
    takeRefundAway(world);

    await user.click(edit);

    const drawer = await screen.findByRole("dialog");
    expect(await within(drawer).findByRole("checkbox", { name: "list_orders" })).toBeChecked();
    expect(tick(drawer, "create_refund")).not.toBeChecked();
  });

  it("Edit of a grant that someone removed opens nothing and says so", async () => {
    const world = setupTwoTools();
    const { user, edit } = await openOldPage(world);
    world.server.removeGrant(world.agent, world.upstream.id);

    await user.click(edit);

    expect(await screen.findByText("This grant is already removed")).toBeVisible();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByText("No grants yet")).toBeVisible();
  });

  it("Edit opens nothing when the current grants can't be loaded", async () => {
    const world = setupTwoTools();
    const { user, edit } = await openOldPage(world);
    intercept(world.server, isAgentRead(world), () =>
      Promise.resolve(errorResponse(500, "VF_INTERNAL")),
    );

    await user.click(edit);

    expect(await screen.findByText("Could not load the current grants")).toBeVisible();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("a tool taken away while the drawer is open does not come back with Save", async () => {
    const world = setupTwoTools();
    seedTools(world, ["get_customer"]);
    const { user, drawer } = await openEdit(world);
    await within(drawer).findByRole("checkbox", { name: "create_refund" });
    takeRefundAway(world);

    await user.click(save(drawer));

    await expectAlert("This grant changed while you were editing", /current access is shown/);
    expect(grantBodies(world)).toHaveLength(0);
    expect(tick(drawer, "create_refund")).not.toBeChecked();
    expect(tick(drawer, "list_orders")).toBeChecked();
    await user.click(tick(drawer, "get_customer"));
    await user.click(save(drawer));
    await expectClosed();
    expect(grantBodies(world)).toEqual([
      { toolScope: "listed", allowedToolNames: ["list_orders", "get_customer"] },
    ]);
  });

  it("a grant removed while the drawer is open is not made again by Save", async () => {
    const world = setupTwoTools();
    const { user, drawer } = await openEdit(world);
    await within(drawer).findByRole("checkbox", { name: "create_refund" });
    world.server.removeGrant(world.agent, world.upstream.id);

    await user.click(save(drawer));

    await expectAlert("This grant changed while you were editing", /someone removed it/i);
    expect(grantBodies(world)).toHaveLength(0);
    expect(tick(drawer, "create_refund")).not.toBeChecked();
    expect(within(drawer).queryByRole("button", { name: "Remove grant" })).not.toBeInTheDocument();
  });

  it("Add does not replace a grant that someone made meanwhile", async () => {
    const world = setupGrants();
    seedTools(world, ["list_orders", "create_refund"]);
    const { user, drawer } = await openAdd(world, world.upstream);
    await user.click(await within(drawer).findByRole("checkbox", { name: "create_refund" }));
    takeRefundAway(world);

    await user.click(save(drawer));

    await expectAlert("This grant changed while you were editing", /current access is shown/);
    expect(grantBodies(world)).toHaveLength(0);
    expect(tick(drawer, "list_orders")).toBeChecked();
    expect(tick(drawer, "create_refund")).not.toBeChecked();
  });

  it("Save sends nothing when the current grant can't be checked", async () => {
    const world = setupTwoTools();
    const { user, drawer } = await openEdit(world);
    await within(drawer).findByRole("checkbox", { name: "create_refund" });
    intercept(world.server, isAgentRead(world), () =>
      Promise.resolve(errorResponse(500, "VF_INTERNAL")),
    );

    await user.click(save(drawer));

    await expectAlert("Could not check the current grant", /nothing was saved/i);
    expect(grantBodies(world)).toHaveLength(0);
  });

  it("a second click on Save does not make a removed provider grant again without its cap", async () => {
    const world = setupGrants();
    const provider = world.server.seedUpstream(WS_ID, OPENAI);
    world.server.seedGrant(world.agent, provider, { maxOutputTokens: 1000 });
    const { user, drawer } = await openEdit(world, "openai");
    world.server.removeGrant(world.agent, provider.id);

    await user.click(save(drawer));
    await expectAlert("This grant changed while you were editing", /someone removed it/i);
    expect(save(drawer)).toBeDisabled();
    await user.click(save(drawer));

    expect(grantBodies(world)).toHaveLength(0);
    await user.type(within(drawer).getByLabelText("Max output tokens"), "500");
    expect(save(drawer)).toBeEnabled();
  });

  it("a second click on Save does not hide that the person's own change was dropped", async () => {
    const world = setupTwoTools();
    seedTools(world, ["get_customer"]);
    const { user, drawer } = await openEdit(world);
    await user.click(await within(drawer).findByRole("checkbox", { name: "create_refund" }));
    world.server.seedGrant(world.agent, world.upstream, {
      toolScope: LISTED,
      allowedToolNames: ["list_orders", "create_refund", "get_customer"],
    });

    await user.click(save(drawer));
    await expectAlert("This grant changed while you were editing", /current access is shown/);
    expect(tick(drawer, "create_refund")).toBeChecked();
    expect(save(drawer)).toBeDisabled();

    await user.click(tick(drawer, "create_refund"));
    await user.click(save(drawer));
    await expectClosed();
    expect(grantBodies(world)).toEqual([
      { toolScope: "listed", allowedToolNames: ["list_orders", "get_customer"] },
    ]);
  });

  it("another click while the grants load drops the form, so it never opens over a dialog", async () => {
    const world = setupTwoTools();
    const { user, edit } = await openOldPage(world);
    const gate = createGate();
    let answered = 0;
    intercept(world.server, isAgentRead(world), async (forward) => {
      await gate.wait;
      answered += 1;
      return forward();
    });
    await user.click(edit);
    await user.click(button("Pause agent"));
    const dialog = await screen.findByRole("dialog", { name: /pause/i });
    gate.open();
    await waitFor(() => {
      expect(answered).toBe(1);
    });
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(screen.getAllByRole("dialog")).toEqual([dialog]);
  });
});

describe("grants: a retry after a lost answer", () => {
  async function loseFirstSave(world: IGrantsWorld) {
    const provider = world.server.seedUpstream(WS_ID, OPENAI);
    let saves = 0;
    intercept(world.server, isGrantWrite, async (forward) => {
      saves += 1;
      await forward();
      return new Response("", { status: 504 });
    });
    const { user, drawer } = await openAdd(world, provider);
    await user.type(within(drawer).getByLabelText("Max output tokens"), "500");
    await user.click(save(drawer));
    await expectAlert("We lost the answer", /may be saved/);
    return { user, drawer, provider, saves: () => saves };
  }

  it("finds the grant that the first save made, and sends nothing again", async () => {
    const world = setupGrants();
    const { user, drawer, saves } = await loseFirstSave(world);

    await user.click(save(drawer));

    await expectClosed();
    expect(saves()).toBe(1);
  });

  it("does not say that nothing was saved when the grant is another one now", async () => {
    const world = setupGrants();
    const { user, drawer, provider } = await loseFirstSave(world);
    world.server.seedGrant(world.agent, provider, { maxOutputTokens: 200 });

    await user.click(save(drawer));

    await expectAlert("This grant changed while you were editing", /earlier save may have worked/i);
    expect(drawer).not.toHaveTextContent(/nothing was saved/i);
    expect(within(drawer).getByLabelText("Max output tokens")).toHaveValue("200");
  });

  it("does not say that nothing was saved when the current grant can't be read", async () => {
    const world = setupGrants();
    const { user, drawer } = await loseFirstSave(world);
    intercept(
      world.server,
      (method, url) => method === "GET" && url.pathname.endsWith(`/agents/${world.agent.id}`),
      () => Promise.resolve(errorResponse(500, "VF_INTERNAL")),
    );

    await user.click(save(drawer));

    await expectAlert("Could not check the current grant", /earlier save may have worked/i);
    expect(drawer).not.toHaveTextContent(/nothing was saved/i);
  });
});

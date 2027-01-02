import { screen } from "@testing-library/react";
import { vi } from "vitest";
import type { WorkspaceRole } from "../../src/features/workspaces/index.ts";
import { FakeApiServer } from "../fakes/fake-api-server.ts";

export const WS_ID = "ws_00000000-0000-4000-8000-000000000001";
export const POLICIES_URL = "/w/acme-pay/policies";
export const DRAFT_URL = "/w/acme-pay/policies/draft";

export interface IPoliciesWorld {
  readonly server: FakeApiServer;
  readonly userId: string;
}

export function setupPolicies(role: WorkspaceRole = "owner"): IPoliciesWorld {
  const server = new FakeApiServer({ delayMs: 0 });
  vi.stubGlobal("fetch", server.fetch);
  const member = server.seedUser({
    email: "arjun@acmepay.in",
    display_name: "Arjun Menon",
    workspaces: [{ id: WS_ID, slug: "acme-pay", name: "Acme Pay", role }],
  });
  server.seedSession(member);
  return { server, userId: member.id };
}

export function button(name: RegExp): HTMLElement {
  return screen.getByRole("button", { name });
}

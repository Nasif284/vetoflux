import { describe, expect, it } from "vitest";
import { SecretText } from "../../../../../shared/domain/value-objects/secret-text.value-object.ts";
import type {
  IAgentKeySummary,
  ICreateAgentKeyResult,
} from "../../../application/ports/use-cases/create-agent-key.use-case.port.ts";
import type { IListAgentKeysResult } from "../../../application/ports/use-cases/list-agent-keys.use-case.port.ts";
import {
  toAgentKeyPage,
  toAgentKeyResponse,
  toCreatedAgentKeyResponse,
} from "./agent-key.presenter.ts";

const KEY_UUID = "0193a5e1-7b1c-7d2e-8f3a-4b5c6d7e8f01";
const SECOND_UUID = "0193a5e1-7b1c-7d2e-8f3a-4b5c6d7e8f02";
const AGENT_UUID = "0193a5e2-7b1c-7d2e-8f3a-4b5c6d7e8f01";
const CREATED = new Date("2026-12-08T10:00:00Z");
const EXPIRES = new Date("2027-01-08T10:00:00Z");
const USED = new Date("2026-12-09T11:30:00Z");
const REVOKED = new Date("2026-12-10T08:00:00Z");
const FULL_KEY = "vf_live_Rnd1xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx";

const PUBLIC_KEYS = [
  "agentId",
  "createdAt",
  "expiresAt",
  "id",
  "keyPrefix",
  "lastUsedAt",
  "mode",
  "revokeReason",
  "revokedAt",
  "state",
];

function aSummary(overrides: Partial<IAgentKeySummary> = {}): IAgentKeySummary {
  return {
    id: KEY_UUID,
    agentId: AGENT_UUID,
    mode: "live",
    keyPrefix: "vf_live_Rnd1",
    expiresAt: null,
    lastUsedAt: null,
    revokedAt: null,
    revokeReason: null,
    createdAt: CREATED,
    state: "active",
    ...overrides,
  };
}

function aCreated(): ICreateAgentKeyResult {
  return { ...aSummary(), secret: SecretText.of(FULL_KEY) };
}

function expectNoHash(value: unknown): void {
  expect(JSON.stringify(value).toLowerCase()).not.toContain("hash");
}

describe("toAgentKeyResponse", () => {
  it("lists exactly the public fields and never a secret", () => {
    const response = toAgentKeyResponse(aSummary());

    expect(Object.keys(response).sort()).toEqual(PUBLIC_KEYS);
    expect(response).not.toHaveProperty("secret");
  });

  it("gives the ids as key_ and agt_ plus the dashed UUID", () => {
    const response = toAgentKeyResponse(aSummary());

    expect(response.id).toBe(`key_${KEY_UUID}`);
    expect(response.agentId).toBe(`agt_${AGENT_UUID}`);
  });

  it("gives dates as ISO strings and missing dates as null", () => {
    const empty = toAgentKeyResponse(aSummary());
    const full = toAgentKeyResponse(
      aSummary({
        expiresAt: EXPIRES,
        lastUsedAt: USED,
        revokedAt: REVOKED,
        revokeReason: "compromised",
        state: "revoked",
      }),
    );

    expect(empty).toMatchObject({
      expiresAt: null,
      lastUsedAt: null,
      revokedAt: null,
      revokeReason: null,
      createdAt: "2026-12-08T10:00:00.000Z",
    });
    expect(full).toMatchObject({
      expiresAt: "2027-01-08T10:00:00.000Z",
      lastUsedAt: "2026-12-09T11:30:00.000Z",
      revokedAt: "2026-12-10T08:00:00.000Z",
      revokeReason: "compromised",
      state: "revoked",
    });
  });

  it("passes mode, prefix and state through and has no hash field", () => {
    const response = toAgentKeyResponse(aSummary({ mode: "test", keyPrefix: "vf_test_abcd" }));

    expect(response).toMatchObject({ mode: "test", keyPrefix: "vf_test_abcd", state: "active" });
    expectNoHash(response);
  });
});

describe("toAgentKeyPage", () => {
  it("maps every item without a secret and gives the page meta", () => {
    const result: IListAgentKeysResult = {
      items: [aSummary(), aSummary({ id: SECOND_UUID })],
      page: 1,
      limit: 50,
      totalItems: 2,
      totalPages: 1,
    };

    const page = toAgentKeyPage(result);

    expect(page.data.map((item) => item.id)).toEqual([`key_${KEY_UUID}`, `key_${SECOND_UUID}`]);
    expect(page.meta).toEqual({ page: 1, limit: 50, totalItems: 2, totalPages: 1 });
    for (const item of page.data) {
      expect(item).not.toHaveProperty("secret");
    }
    expectNoHash(page);
  });
});

describe("toCreatedAgentKeyResponse", () => {
  it("adds the revealed secret to the public fields", () => {
    const response = toCreatedAgentKeyResponse(aCreated());

    expect(Object.keys(response).sort()).toEqual([...PUBLIC_KEYS, "secret"].sort());
    expect(response.secret).toBe(FULL_KEY);
    expect(response.id).toBe(`key_${KEY_UUID}`);
    expect(response.agentId).toBe(`agt_${AGENT_UUID}`);
  });

  it("has no hash field", () => {
    expectNoHash(toCreatedAgentKeyResponse(aCreated()));
  });
});

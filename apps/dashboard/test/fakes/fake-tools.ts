import { createHash } from "node:crypto";
import type { components } from "../../src/shared/api-client/schema.gen.ts";

type ErrorCode = components["schemas"]["ErrorBody"]["code"];
type ErrorDetail = components["schemas"]["ErrorDetailResponse"];
type SyncResult = components["schemas"]["SyncResultResponse"];
type ToolFingerprintResponse = components["schemas"]["ToolFingerprintResponse"];
type ToolResponse = components["schemas"]["ToolResponse"];

export type ToolDefinition = Record<string, unknown>;
type ToolLabels = ToolResponse["labels"];
type FingerprintStatus = ToolFingerprintResponse["status"];

export type FakeFingerprintRecord = Omit<
  ToolFingerprintResponse,
  "toolId" | "isCurrent" | "isApproved"
>;

export interface IFakeToolRecord {
  readonly id: string;
  readonly workspaceId: string;
  readonly upstreamId: string;
  readonly name: string;
  disabled: boolean;
  /** True when the server no longer lists the tool, or its upstream was archived. */
  archived: boolean;
  labels: ToolLabels;
  labelSource: ToolResponse["labelSource"];
  currentFingerprintId: string;
  approvedFingerprintId: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
  createdAt: string;
  updatedAt: string;
  version: number;
  /** Oldest first; the API answers them newest first. */
  readonly fingerprints: FakeFingerprintRecord[];
}

export type SeedDefinition = Partial<Omit<FakeFingerprintRecord, "definition">> & {
  readonly definition?: ToolDefinition;
};

export interface ISeedToolOptions {
  readonly upstreamId: string;
  readonly name?: string;
  /** Oldest first; one pending definition by default. */
  readonly versions?: readonly SeedDefinition[];
  /** Version numbers as the page shows them: 1 is the oldest. The newest is served by default. */
  readonly current?: number;
  readonly approved?: number | null;
  readonly disabled?: boolean;
  readonly labels?: Partial<ToolLabels>;
  readonly labelSource?: ToolResponse["labelSource"];
  readonly firstSeenAt?: string;
  readonly lastSeenAt?: string;
}

export interface IFakeSyncFailure {
  readonly status: number;
  readonly code: ErrorCode;
  readonly details?: readonly ErrorDetail[];
  readonly retryAfterSeconds?: number;
}

export const TOOL_STATUSES: readonly ToolResponse["status"][] = ["held", "active", "disabled"];
export const LABEL_FIELDS: readonly (keyof ToolLabels)[] = [
  "readsPrivate",
  "readsUntrusted",
  "sendsExternal",
  "writesData",
  "canReceivePii",
];

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(",")}]`;
  }
  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function sha256(value: unknown): string {
  return createHash("sha256").update(canonicalJson(value)).digest("hex");
}

/** Hashes as the API: `name` and `_meta` are in neither hash. */
function definitionHashes(definition: ToolDefinition) {
  const covered = Object.entries(definition).filter(
    ([field]) => !["name", "title", "description", "_meta"].includes(field),
  );
  return {
    descriptionHash: sha256({
      description: definition["description"] ?? null,
      title: definition["title"] ?? null,
    }),
    schemaHash: sha256({ annotations: null, outputSchema: null, ...Object.fromEntries(covered) }),
  };
}

function newFingerprint(seed: SeedDefinition, name: string, createdAt: string) {
  const definition: ToolDefinition = {
    name,
    description: "Fetches a page.",
    inputSchema: { type: "object", properties: { url: { type: "string" } } },
    ...seed.definition,
  };
  return {
    id: `fp_${crypto.randomUUID()}`,
    status: "pending_review" as FingerprintStatus,
    reviewedBy: null,
    reviewedAt: null,
    createdAt,
    scanFindings: null,
    ...definitionHashes(definition),
    ...seed,
    definition,
  };
}

export function newToolRecord(
  workspaceId: string,
  createdAt: string,
  options: ISeedToolOptions,
): IFakeToolRecord {
  const { name = "fetch_url", versions = [{}], approved = null } = options;
  const fingerprints = versions.map((version) => newFingerprint(version, name, createdAt));
  const current = fingerprints[(options.current ?? fingerprints.length) - 1];
  if (current === undefined) {
    throw new Error("The current version is not seeded");
  }
  const approvedFingerprint = approved === null ? undefined : fingerprints[approved - 1];
  if (approvedFingerprint !== undefined) {
    approvedFingerprint.status = "approved";
  }
  return {
    id: `tool_${crypto.randomUUID()}`,
    workspaceId,
    upstreamId: options.upstreamId,
    name,
    disabled: options.disabled ?? false,
    archived: false,
    labels: {
      readsPrivate: true,
      readsUntrusted: true,
      sendsExternal: true,
      writesData: true,
      canReceivePii: false,
      ...options.labels,
    },
    labelSource: options.labelSource ?? "suggested",
    currentFingerprintId: current.id,
    approvedFingerprintId: approvedFingerprint?.id ?? null,
    firstSeenAt: options.firstSeenAt ?? createdAt,
    lastSeenAt: options.lastSeenAt ?? createdAt,
    createdAt,
    updatedAt: createdAt,
    version: 1,
    fingerprints,
  };
}

export function touchTool(tool: IFakeToolRecord): void {
  tool.version += 1;
  tool.updatedAt = new Date().toISOString();
}

/** The server lists this definition now: a known one becomes current again, a new one is added. */
export function serveDefinition(tool: IFakeToolRecord, definition: ToolDefinition): boolean {
  const served = newFingerprint({ definition }, tool.name, new Date().toISOString());
  const known = tool.fingerprints.find(
    (fingerprint) =>
      fingerprint.descriptionHash === served.descriptionHash &&
      fingerprint.schemaHash === served.schemaHash,
  );
  if (known === undefined) {
    tool.fingerprints.push(served);
  }
  const nextId = known?.id ?? served.id;
  if (nextId === tool.currentFingerprintId) {
    return false;
  }
  tool.currentFingerprintId = nextId;
  touchTool(tool);
  return true;
}

/** Status is derived, as in the API. */
export function toToolResponse(tool: IFakeToolRecord): ToolResponse {
  const isApproved = tool.approvedFingerprintId === tool.currentFingerprintId;
  const status = tool.disabled ? "disabled" : isApproved ? "active" : "held";
  const title = currentFingerprint(tool).definition["title"];
  return {
    id: tool.id,
    name: tool.name,
    title: typeof title === "string" ? title : null,
    upstreamId: tool.upstreamId,
    status,
    heldReason: status !== "held" ? null : tool.approvedFingerprintId === null ? "new" : "changed",
    labels: { ...tool.labels },
    labelSource: tool.labelSource,
    currentFingerprintId: tool.currentFingerprintId,
    approvedFingerprintId: tool.approvedFingerprintId,
    firstSeenAt: tool.firstSeenAt,
    lastSeenAt: tool.lastSeenAt,
    createdAt: tool.createdAt,
    updatedAt: tool.updatedAt,
    version: tool.version,
  };
}

export function currentFingerprint(tool: IFakeToolRecord): FakeFingerprintRecord {
  const current = tool.fingerprints.find(({ id }) => id === tool.currentFingerprintId);
  if (current === undefined) {
    throw new Error("The current definition is missing");
  }
  return current;
}

export function toFingerprintResponse(
  tool: IFakeToolRecord,
  fingerprint: FakeFingerprintRecord,
): ToolFingerprintResponse {
  return {
    ...fingerprint,
    toolId: tool.id,
    isCurrent: fingerprint.id === tool.currentFingerprintId,
    isApproved: fingerprint.id === tool.approvedFingerprintId,
  };
}

/** The review rules of the API: null when the approval was saved, else its error code. */
export function approveFingerprint(
  tool: IFakeToolRecord,
  fingerprint: FakeFingerprintRecord,
  userId: string,
): ErrorCode | null {
  const isCurrent = fingerprint.id === tool.currentFingerprintId;
  const isApproved = fingerprint.id === tool.approvedFingerprintId;
  const isApprovedBefore = fingerprint.status === "approved" && isCurrent && !isApproved;
  if (fingerprint.status !== "pending_review" && !isApprovedBefore) {
    return "VF_ALREADY_REVIEWED";
  }
  if (!isCurrent) {
    return "VF_CONFLICT";
  }
  if (!isApprovedBefore) {
    fingerprint.status = "approved";
    fingerprint.reviewedBy = userId;
    fingerprint.reviewedAt = new Date().toISOString();
  }
  tool.approvedFingerprintId = fingerprint.id;
  touchTool(tool);
  return null;
}

export function rejectFingerprint(
  tool: IFakeToolRecord,
  fingerprint: FakeFingerprintRecord,
  userId: string,
): ErrorCode | null {
  if (fingerprint.status !== "pending_review") {
    return "VF_ALREADY_REVIEWED";
  }
  fingerprint.status = "rejected";
  fingerprint.reviewedBy = userId;
  fingerprint.reviewedAt = new Date().toISOString();
  touchTool(tool);
  return null;
}

/** Applies what the server lists to the known tools; `add` stores a tool seen for the first time. */
export function applySync(
  tools: readonly IFakeToolRecord[],
  served: readonly ToolDefinition[],
  add: (name: string, definition: ToolDefinition) => IFakeToolRecord,
): SyncResult {
  const syncedAt = new Date().toISOString();
  const counts = { added: 0, changed: 0, removed: 0, restored: 0, unchanged: 0 };
  const listed = served.map((definition) => {
    const name = String(definition["name"]);
    const known = tools.find((tool) => tool.name === name);
    if (known === undefined) {
      counts.added += 1;
      return add(name, definition);
    }
    const isChanged = serveDefinition(known, definition);
    if (known.archived) {
      known.archived = false;
      counts.restored += 1;
    } else if (isChanged) {
      counts.changed += 1;
    } else {
      counts.unchanged += 1;
    }
    known.lastSeenAt = syncedAt;
    return known;
  });
  for (const tool of tools) {
    if (!tool.archived && !listed.includes(tool)) {
      tool.archived = true;
      counts.removed += 1;
    }
  }
  const held = listed.filter((tool) => toToolResponse(tool).status === "held").length;
  return { ...counts, held, toolCount: listed.length, durationMs: 180, syncedAt };
}

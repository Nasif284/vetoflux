import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect } from "vitest";
import { CatalogError, parseCatalog, renderCodes } from "./catalog.ts";
import type { ICatalogEntry } from "./catalog.ts";

const packageDir = resolve(import.meta.dirname, "..");

function readPackageFile(name: string): string {
  return readFileSync(resolve(packageDir, name), "utf8");
}

function catalogOf(...items: string[]): string {
  return `codes:\n${items.join("\n")}\n`;
}

function entry(code: string, extraLines: string[] = [], description = "A description"): string {
  const lines = [`  - code: ${code}`, `    description: ${description}`];
  for (const line of extraLines) {
    lines.push(`    ${line}`);
  }
  return lines.join("\n");
}

function problemsOf(source: string): readonly string[] {
  try {
    parseCatalog(source);
  } catch (error) {
    if (error instanceof CatalogError) {
      return error.problems;
    }
    throw error;
  }
  throw new Error("parseCatalog accepted input that should have been rejected");
}

function joined(problems: readonly string[]): string {
  return problems.join("\n");
}

describe("parseCatalog rejects bad input", () => {
  it("generator fails on a duplicate code", () => {
    const source = catalogOf(entry("VF_SAME"), entry("VF_SAME"));
    expect(() => parseCatalog(source)).toThrow(CatalogError);
    expect(joined(problemsOf(source))).toContain("VF_SAME");
  });

  it.each(["vf_lower", "VF-DASH", "NOT_VF", "VF_", "VF_lower"])(
    "generator fails on a code not matching ^VF_[A-Z0-9_]+$ (%s)",
    (badCode) => {
      const source = catalogOf(entry(`"${badCode}"`));
      expect(() => parseCatalog(source)).toThrow(CatalogError);
      expect(joined(problemsOf(source))).toContain(badCode);
    },
  );

  it("generator fails on a duplicate JSON-RPC code", () => {
    const source = catalogOf(
      entry("VF_ONE", ["jsonrpc_code: -32001"]),
      entry("VF_TWO", ["jsonrpc_code: -32001"]),
    );
    expect(() => parseCatalog(source)).toThrow(CatalogError);
    expect(joined(problemsOf(source))).toContain("-32001");
  });

  it.each(["-32100", "-31999", "-32001.5", "0", '"-32001"'])(
    "generator fails on a JSON-RPC code outside -32099..-32000 or not an integer (%s)",
    (badValue) => {
      const source = catalogOf(entry("VF_RPC", [`jsonrpc_code: ${badValue}`]));
      expect(() => parseCatalog(source)).toThrow(CatalogError);
      expect(joined(problemsOf(source))).toContain("jsonrpc_code");
    },
  );

  it.each(["399", "600", '"404"', "404.5"])(
    "generator fails on an HTTP status outside 400..599 or not an integer (%s)",
    (badValue) => {
      const source = catalogOf(entry("VF_HTTP", [`http_status: ${badValue}`]));
      expect(() => parseCatalog(source)).toThrow(CatalogError);
      expect(joined(problemsOf(source))).toContain("http_status");
    },
  );

  it("generator fails on an unknown field in an entry", () => {
    const source = catalogOf(entry("VF_EXTRA", ["severity: high"]));
    expect(() => parseCatalog(source)).toThrow(CatalogError);
    expect(joined(problemsOf(source))).toContain("severity");
  });

  it("fails on a missing description", () => {
    const source = catalogOf("  - code: VF_NO_DESC");
    expect(() => parseCatalog(source)).toThrow(CatalogError);
    expect(joined(problemsOf(source))).toContain("description");
  });

  it("fails on an empty description", () => {
    const source = catalogOf(entry("VF_EMPTY_DESC", [], '""'));
    expect(() => parseCatalog(source)).toThrow(CatalogError);
    expect(joined(problemsOf(source))).toContain("description");
  });

  it("fails when retryable is not a boolean", () => {
    const source = catalogOf(entry("VF_RETRY", ['retryable: "yes"']));
    expect(() => parseCatalog(source)).toThrow(CatalogError);
    expect(joined(problemsOf(source))).toContain("retryable");
  });

  it("fails on an unknown top-level key", () => {
    const source = `${catalogOf(entry("VF_OK"))}extra: 1\n`;
    expect(() => parseCatalog(source)).toThrow(CatalogError);
    expect(joined(problemsOf(source))).toContain("extra");
  });

  it("fails when the codes list is missing", () => {
    expect(() => parseCatalog("other: []\n")).toThrow(CatalogError);
  });

  it("fails when the codes list is empty", () => {
    expect(() => parseCatalog("codes: []\n")).toThrow(CatalogError);
  });

  it("fails on empty input", () => {
    expect(() => parseCatalog("")).toThrow(CatalogError);
  });

  it("fails on malformed YAML with a CatalogError", () => {
    expect(() => parseCatalog("codes:\n  - code: [unclosed\n")).toThrow(CatalogError);
  });

  it("fails on a duplicate YAML key with a CatalogError", () => {
    const source = "codes:\n  - code: VF_A\n    description: one\n    code: VF_B\n";
    expect(() => parseCatalog(source)).toThrow(CatalogError);
  });

  it("reports every problem, not only the first", () => {
    const source = catalogOf(
      entry("bad_one", ["http_status: 200"]),
      entry("VF_GOOD_NAME", ["jsonrpc_code: -1"]),
    );
    expect(problemsOf(source).length).toBeGreaterThanOrEqual(2);
  });
});

describe("parseCatalog accepts good input", () => {
  it("returns entries in file order with nulls for absent optional fields", () => {
    const source = catalogOf(
      entry("VF_SECOND_IN_ALPHABET"),
      entry("VF_A_FULL", ["http_status: 429", "jsonrpc_code: -32050", "retryable: true"]),
    );
    const entries = parseCatalog(source);
    expect(entries).toEqual([
      {
        code: "VF_SECOND_IN_ALPHABET",
        description: "A description",
        httpStatus: null,
        jsonRpcCode: null,
        retryable: null,
      },
      {
        code: "VF_A_FULL",
        description: "A description",
        httpStatus: 429,
        jsonRpcCode: -32050,
        retryable: true,
      },
    ]);
  });
});

describe("the real catalog.yaml", () => {
  const entries = parseCatalog(readPackageFile("catalog.yaml"));

  function rpcCodeOf(code: string): number | null | undefined {
    return entries.find((item) => item.code === code)?.jsonRpcCode;
  }

  it("catalog maps VF_APPROVAL_PENDING to JSON-RPC -32002", () => {
    expect(rpcCodeOf("VF_APPROVAL_PENDING")).toBe(-32002);
  });

  it.each([
    [-32001, "VF_POLICY_BLOCKED"],
    [-32002, "VF_APPROVAL_PENDING"],
    [-32003, "VF_BUDGET_EXCEEDED"],
    [-32004, "VF_LOOP_DETECTED"],
    [-32005, "VF_TOOL_HELD"],
    [-32006, "VF_APPROVAL_REJECTED"],
    [-32007, "VF_CALL_LIMIT_REACHED"],
    [-32008, "VF_TOOL_DISABLED"],
    [-32009, "VF_UPSTREAM_UNREACHABLE"],
    [-32010, "VF_UPSTREAM_INVALID_RESPONSE"],
    [-32011, "VF_CREDENTIAL_REJECTED"],
  ])("catalog maps MCP decision code %i to %s", (rpcCode, code) => {
    expect(rpcCodeOf(code)).toBe(rpcCode);
    const owners = entries.filter((item) => item.jsonRpcCode === rpcCode);
    expect(owners.map((item) => item.code)).toEqual([code]);
  });

  it.each([
    [500, "VF_INTERNAL"],
    [413, "VF_PAYLOAD_TOO_LARGE"],
  ])(
    "catalog defines HTTP %i code %s with no JSON-RPC code and no retryable flag",
    (status, code) => {
      const found = entries.find((item) => item.code === code);
      expect(found).toBeDefined();
      expect(found?.httpStatus).toBe(status);
      expect(found?.jsonRpcCode).toBeNull();
      expect(found?.retryable).toBeNull();
    },
  );

  it.each(["VF_POLICY_VERSION_UNKNOWN", "VF_TOO_MANY_RULES"])(
    "catalog defines gRPC reason %s with no HTTP status, JSON-RPC code or retryable flag",
    (code) => {
      const found = entries.find((item) => item.code === code);
      expect(found).toBeDefined();
      expect(found?.httpStatus).toBeNull();
      expect(found?.jsonRpcCode).toBeNull();
      expect(found?.retryable).toBeNull();
    },
  );

  it.each([
    ["VF_INVALID_CREDENTIALS", 401],
    ["VF_OAUTH_STATE_INVALID", 400],
    ["VF_REFRESH_REUSED", 401],
    ["VF_TOKEN_INVALID", 400],
  ])(
    "catalog defines auth code %s with HTTP %i, no JSON-RPC code and retryable false",
    (code, status) => {
      const found = entries.find((item) => item.code === code);
      expect(found).toBeDefined();
      expect(found?.httpStatus).toBe(status);
      expect(found?.jsonRpcCode).toBeNull();
      expect(found?.retryable).toBe(false);
    },
  );

  it.each([
    ["VF_LAST_OWNER", 409],
    ["VF_INVITE_EXPIRED", 410],
  ])(
    "catalog defines workspace code %s with HTTP %i, no JSON-RPC code and retryable false",
    (code, status) => {
      const found = entries.find((item) => item.code === code);
      expect(found).toBeDefined();
      expect(found?.httpStatus).toBe(status);
      expect(found?.jsonRpcCode).toBeNull();
      expect(found?.retryable).toBe(false);
    },
  );

  it("catalog defines VF_KEY_LIMIT with HTTP 409, no JSON-RPC code and retryable false", () => {
    const found = entries.find((item) => item.code === "VF_KEY_LIMIT");
    expect(found).toBeDefined();
    expect(found?.httpStatus).toBe(409);
    expect(found?.jsonRpcCode).toBeNull();
    expect(found?.retryable).toBe(false);
  });

  it("catalog defines VF_DRAFT_EXISTS with HTTP 409, no JSON-RPC code and retryable false", () => {
    const found = entries.find((item) => item.code === "VF_DRAFT_EXISTS");
    expect(found).toBeDefined();
    expect(found?.httpStatus).toBe(409);
    expect(found?.jsonRpcCode).toBeNull();
    expect(found?.retryable).toBe(false);
  });

  it("catalog defines VF_ACCOUNT_LOCKED with HTTP 423, no JSON-RPC code and retryable false", () => {
    const found = entries.find((item) => item.code === "VF_ACCOUNT_LOCKED");
    expect(found).toBeDefined();
    expect(found?.httpStatus).toBe(423);
    expect(found?.jsonRpcCode).toBeNull();
    expect(found?.retryable).toBe(false);
  });

  it("the email-first sign-up removed VF_EMAIL_NOT_VERIFIED and VF_ALREADY_VERIFIED from the catalog", () => {
    const codes = entries.map((item) => item.code);
    expect(codes).not.toContain("VF_EMAIL_NOT_VERIFIED");
    expect(codes).not.toContain("VF_ALREADY_VERIFIED");
  });

  it("catalog defines VF_OAUTH_EMAIL_UNVERIFIED with HTTP 400, no JSON-RPC code and retryable false", () => {
    const found = entries.find((item) => item.code === "VF_OAUTH_EMAIL_UNVERIFIED");
    expect(found).toBeDefined();
    expect(found?.httpStatus).toBe(400);
    expect(found?.jsonRpcCode).toBeNull();
    expect(found?.retryable).toBe(false);
  });

  it("VF_INTERNAL is the only code with http_status 500", () => {
    const owners = entries.filter((item) => item.httpStatus === 500);
    expect(owners.map((item) => item.code)).toEqual(["VF_INTERNAL"]);
  });
});

describe("package manifest", () => {
  it("package has no runtime dependencies", () => {
    const manifest: unknown = JSON.parse(readPackageFile("package.json"));
    expect(typeof manifest).toBe("object");
    expect(manifest).not.toBeNull();
    const dependencies =
      manifest !== null && typeof manifest === "object" && "dependencies" in manifest
        ? manifest.dependencies
        : undefined;
    if (dependencies === undefined) {
      return;
    }
    expect(dependencies).toBeTypeOf("object");
    expect(Object.keys(dependencies ?? {})).toEqual([]);
  });
});

describe("renderCodes", () => {
  const entries: ICatalogEntry[] = [
    {
      code: "VF_FIRST",
      description: "First code",
      httpStatus: 400,
      jsonRpcCode: null,
      retryable: false,
    },
    {
      code: "VF_SECOND",
      description: "Second code",
      httpStatus: null,
      jsonRpcCode: -32001,
      retryable: null,
    },
  ];

  it("contains each code as a key", () => {
    const output = renderCodes(entries);
    for (const item of entries) {
      expect(output).toContain(item.code);
    }
  });

  it("exports a type named ErrorCode", () => {
    expect(renderCodes(entries)).toMatch(/export type ErrorCode\b/);
  });

  it("exports ErrorCodes, naming each code without its VF_ prefix", () => {
    const output = renderCodes(entries);
    expect(output).toMatch(/export const ErrorCodes\b/);
    expect(output).toContain('FIRST: "VF_FIRST"');
    expect(output).toContain('SECOND: "VF_SECOND"');
  });

  it("is deterministic for the same input", () => {
    expect(renderCodes(entries)).toBe(renderCodes(entries));
  });
});

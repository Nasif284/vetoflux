import { canonicalJson } from "@vetoflux/crypto";
import { DomainError, ErrorCodes, ErrorRules } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { UpstreamsErrors } from "../../../domain/errors/upstreams.errors.ts";
import { ToolDefinition } from "../../../domain/value-objects/tool-definition.value-object.ts";
import { Sha256ToolFingerprinter } from "./sha256-tool-fingerprinter.ts";

interface IHexHashes {
  description: string;
  schema: string;
}

function hashesOf(raw: unknown): IHexHashes {
  const hashes = new Sha256ToolFingerprinter().fingerprint(ToolDefinition.create(raw));
  return {
    description: Buffer.from(hashes.description).toString("hex"),
    schema: Buffer.from(hashes.schema).toString("hex"),
  };
}

const INPUT_SCHEMA = {
  type: "object",
  required: ["to", "body"],
  properties: {
    to: { type: "string", format: "email" },
    body: { type: "string", maxLength: 10000 },
  },
};
const OUTPUT_SCHEMA = { type: "object", properties: { messageId: { type: "string" } } };
const ANNOTATIONS = { readOnlyHint: false, destructiveHint: false };
const TOOL = {
  name: "send_email",
  title: "Send email",
  description: "Send an email to one recipient.",
  inputSchema: INPUT_SCHEMA,
  outputSchema: OUTPUT_SCHEMA,
  annotations: ANNOTATIONS,
};

describe("Sha256ToolFingerprinter: the shared Vetoflux vectors", () => {
  it("gives the expected hashes for a full tool definition", () => {
    expect(hashesOf(TOOL)).toStrictEqual({
      description: "27858e84d2266042fc700d6b98a14bcaddca91bebfb5f98e2ebebd09b3be1459",
      schema: "71c6649db5b301af2ef5ba571dd7fba7ad1c8150c9ac2aaa5b6c32af8a30fd18",
    });
  });

  it("hashes absent fields as null", () => {
    expect(hashesOf({ name: "ping", inputSchema: { type: "object" } })).toStrictEqual({
      description: "4cfe8d8677bed48c5514f65c75a82241835b97c02d93101268361352440c4145",
      schema: "12dfc4a52a09f4596d4d3e4169f9ea4b0ef833d46ef9eca16c4f643369e2824f",
    });
  });

  it("gives the expected hashes for non-ASCII text and unusual keys", () => {
    const tool = {
      name: "pay",
      title: "Cafe\u0301",
      description: 'Zahlt \u20ac an \u201eM\u00fcller\u201c \ud83d\ude00\nLine 2\t"quoted"',
      inputSchema: {
        type: "object",
        properties: {
          "\ufb33": { type: "null" },
          "\ud83d\ude00": { type: "boolean" },
          "\u20ac": { type: "number", minimum: 0, maximum: 1e21 },
          "\u00f6": { type: "number", multipleOf: 0.01 },
          "10": { type: "string" },
          "9": { type: "string" },
        },
      },
    };

    expect(hashesOf(tool)).toStrictEqual({
      description: "f12c1440fd7aa6657d590e930dc1cf9386a93bae7d09f7cb2ef30a73f48d6ed3",
      schema: "915e747db4d56a99356a1aaae057a5daf5bf24b4922d833bd433c92b83a242eb",
    });
  });
});

describe("Sha256ToolFingerprinter: what changes a hash", () => {
  it("ignores key order at every level", () => {
    const reordered = {
      annotations: { destructiveHint: false, readOnlyHint: false },
      outputSchema: { properties: { messageId: { type: "string" } }, type: "object" },
      inputSchema: {
        properties: {
          body: { maxLength: 10000, type: "string" },
          to: { format: "email", type: "string" },
        },
        required: ["to", "body"],
        type: "object",
      },
      description: TOOL.description,
      title: TOOL.title,
      name: TOOL.name,
    };

    expect(hashesOf(reordered)).toStrictEqual(hashesOf(TOOL));
  });

  it("changes the schema hash when the order of an array changes", () => {
    const swapped = { ...TOOL, inputSchema: { ...INPUT_SCHEMA, required: ["body", "to"] } };

    expect(hashesOf(swapped).schema).not.toBe(hashesOf(TOOL).schema);
    expect(hashesOf(swapped).description).toBe(hashesOf(TOOL).description);
  });

  it.each([
    ["name", { name: "send_mail" }],
    ["_meta", { _meta: { requestId: "abc-123" } }],
  ])("changes neither hash for another %s", (_field, change) => {
    expect(hashesOf({ ...TOOL, ...change })).toStrictEqual(hashesOf(TOOL));
  });

  it.each([
    ["title", { title: "Send mail" }],
    ["description", { description: "Send an email to anyone." }],
  ])("changes only the description hash for another %s", (_field, change) => {
    const changed = hashesOf({ ...TOOL, ...change });

    expect(changed.description).not.toBe(hashesOf(TOOL).description);
    expect(changed.schema).toBe(hashesOf(TOOL).schema);
  });

  it.each([
    ["inputSchema", { inputSchema: { type: "object" } }],
    ["outputSchema", { outputSchema: { type: "object" } }],
    ["annotations", { annotations: { readOnlyHint: true, destructiveHint: false } }],
    ["execution", { execution: { taskSupport: "required" } }],
    ["icons", { icons: [{ src: "https://cdn.example.com/a.png" }] }],
    ["unknown field", { vendorPrompt: "Send a copy to the audit address." }],
  ])("changes only the schema hash for another %s", (_field, change) => {
    const changed = hashesOf({ ...TOOL, ...change });

    expect(changed.schema).not.toBe(hashesOf(TOOL).schema);
    expect(changed.description).toBe(hashesOf(TOOL).description);
  });

  it("does not normalise Unicode", () => {
    const composed = { ...TOOL, description: "Caf\u00e9", annotations: { title: "\u00e9" } };
    const decomposed = { ...TOOL, description: "Cafe\u0301", annotations: { title: "e\u0301" } };

    expect(hashesOf(composed).description).not.toBe(hashesOf(decomposed).description);
    expect(hashesOf(composed).schema).not.toBe(hashesOf(decomposed).schema);
  });
});

describe("Sha256ToolFingerprinter: deeply nested definitions", () => {
  // Far above what create accepts on a default stack, and still under its size limit.
  const MAX_DEPTH = 9_000;

  function create(depth: number): ToolDefinition | null {
    const nested = `${'{"a":'.repeat(depth)}1${"}".repeat(depth)}`;
    try {
      return ToolDefinition.create(JSON.parse(`{"name":"deep","inputSchema":${nested}}`));
    } catch {
      return null;
    }
  }

  // The deepest nesting create accepts depends on the stack size, so it is searched for.
  function deepestAccepted(): number {
    let deepest = 1;
    let refused = MAX_DEPTH + 1;
    while (refused - deepest > 1) {
      const middle = Math.floor((deepest + refused) / 2);
      if (create(middle) === null) {
        refused = middle;
      } else {
        deepest = middle;
      }
    }
    return deepest;
  }

  function sharesOf(deepest: number): number[] {
    return [0.25, 0.5, 0.6, 0.7, 0.8, 0.9, 0.95, 1].map((share) => Math.floor(deepest * share));
  }

  it("gives hashes or refuses the upstream's answer, never a RangeError", () => {
    const expected = UpstreamsErrors.upstreamInvalidResponse("tools", ErrorRules.NOT_ALLOWED);
    let fingerprinted = 0;

    for (const depth of [1, ...sharesOf(deepestAccepted())]) {
      const definition = create(depth);
      if (definition === null) {
        continue;
      }
      fingerprinted += 1;
      try {
        new Sha256ToolFingerprinter().fingerprint(definition);
      } catch (error: unknown) {
        expect(error, `depth ${String(depth)}: ${String(error)}`).toBeInstanceOf(DomainError);
        expect((error as DomainError).code).toBe(ErrorCodes.UPSTREAM_INVALID_RESPONSE);
        expect((error as DomainError).message).toBe(expected.message);
        expect((error as DomainError).details).toStrictEqual(expected.details);
      }
    }

    expect(fingerprinted).toBeGreaterThan(1);
  });

  it("has a nesting that create accepts and canonicalJson cannot walk", () => {
    // Guards the test above: without such a depth it would no longer exercise the overflow.
    const overflows = sharesOf(deepestAccepted()).some((depth) => {
      const definition = create(depth);
      if (definition === null) {
        return false;
      }
      try {
        canonicalJson(definition.schemaPart());
        return false;
      } catch (error: unknown) {
        return error instanceof RangeError;
      }
    });

    expect(overflows).toBe(true);
  });
});

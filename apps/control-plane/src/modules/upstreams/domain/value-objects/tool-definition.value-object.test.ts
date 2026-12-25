import { ErrorCodes, ErrorRules, isDomainError, type DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { ToolDefinition } from "./tool-definition.value-object.ts";

const MAX_BYTES = 65_536;

function thrown(fn: () => unknown): DomainError {
  try {
    fn();
  } catch (error) {
    if (isDomainError(error)) return error;
    throw new Error("expected a DomainError", { cause: error });
  }
  throw new Error("expected the call to throw");
}

function expectRefused(raw: unknown, field: string, rule: string): void {
  const error = thrown(() => ToolDefinition.create(raw));
  expect(error.code).toBe(ErrorCodes.UPSTREAM_INVALID_RESPONSE);
  expect(error.details).toEqual([{ field, rule }]);
}

function raw(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { name: "read_file", inputSchema: { type: "object" }, ...overrides };
}

function byteSize(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value), "utf8");
}

function ofSize(size: number): Record<string, unknown> {
  const pad = size - byteSize(raw({ description: "" }));
  return raw({ description: "a".repeat(pad) });
}

describe("ToolDefinition.create refusals", () => {
  it.each([
    ["null", null],
    ["undefined", undefined],
    ["an array", []],
    ["a string", "read_file"],
    ["a number", 7],
  ])("refuses %s instead of an object", (_label, value) => {
    expectRefused(value, "tools", ErrorRules.FORMAT);
  });

  it.each([
    ["a missing name", { inputSchema: {} }, ErrorRules.PATTERN],
    ["a numeric name", raw({ name: 1 }), ErrorRules.PATTERN],
    ["a null name", raw({ name: null }), ErrorRules.PATTERN],
    ["a name with a space", raw({ name: "read file" }), ErrorRules.PATTERN],
    ["an empty name", raw({ name: "" }), ErrorRules.LENGTH],
    ["a name of 129 characters", raw({ name: "a".repeat(129) }), ErrorRules.LENGTH],
  ])("refuses %s", (_label, value, rule) => {
    expectRefused(value, "tools.name", rule);
  });

  it.each([
    ["title", null],
    ["title", 3],
    ["title", { text: "x" }],
    ["description", null],
    ["description", 3],
    ["description", ["x"]],
  ])("refuses a %s of %j", (key, value) => {
    expectRefused(raw({ [key]: value }), `tools.${key}`, ErrorRules.FORMAT);
  });

  it.each(["$ref", "$dynamicRef"])("refuses a %s to another document at any depth", (key) => {
    for (const target of ["https://evil.example/s.json", "other.json", "//evil.example/s", ""]) {
      const schema = { properties: { a: { anyOf: [{ [key]: target }] } } };
      expectRefused(raw({ inputSchema: schema }), "tools", ErrorRules.NOT_ALLOWED);
      expectRefused(raw({ outputSchema: schema }), "tools", ErrorRules.NOT_ALLOWED);
    }
  });

  it("accepts a $ref inside the same schema and a property that is named $ref", () => {
    const inputSchema = {
      $defs: { a: { type: "string" } },
      properties: { a: { $ref: "#/$defs/a" }, b: { $ref: "#" }, $ref: { type: "string" } },
    };
    expect(ToolDefinition.create(raw({ inputSchema })).toJSON()["inputSchema"]).toEqual(
      inputSchema,
    );
  });

  it("refuses a title over 256 characters and accepts one of 256", () => {
    expectRefused(raw({ title: "a".repeat(257) }), "tools.title", ErrorRules.LENGTH);
    expect(ToolDefinition.create(raw({ title: "a".repeat(256) })).title).toHaveLength(256);
  });

  it("refuses a missing inputSchema", () => {
    expectRefused({ name: "read_file" }, "tools.inputSchema", ErrorRules.REQUIRED);
  });

  it.each([
    ["null", null],
    ["an array", []],
    ["a string", "object"],
  ])("refuses an inputSchema that is %s", (_label, inputSchema) => {
    expectRefused(raw({ inputSchema }), "tools.inputSchema", ErrorRules.FORMAT);
  });

  it("refuses a definition of 65537 bytes", () => {
    const value = ofSize(MAX_BYTES + 1);
    expect(byteSize(value)).toBe(MAX_BYTES + 1);
    expectRefused(value, "tools", ErrorRules.LENGTH);
  });

  it("counts bytes, not characters, against the size limit", () => {
    const value = raw({ description: "é".repeat(MAX_BYTES / 2) });
    expect(JSON.stringify(value).length).toBeLessThan(MAX_BYTES);
    expectRefused(value, "tools", ErrorRules.LENGTH);
  });

  it("counts unknown fields and _meta against the size limit", () => {
    const big = "a".repeat(MAX_BYTES);
    expectRefused(raw({ _meta: { big } }), "tools", ErrorRules.LENGTH);
    expectRefused(raw({ extra: big }), "tools", ErrorRules.LENGTH);
  });

  it.each([
    ["an infinite number", JSON.parse("1e400") as unknown],
    ["a negative infinite number", JSON.parse("-1e400") as unknown],
    ["NaN", Number.NaN],
    ["a lone high surrogate", "a\uD800"],
    ["a lone low surrogate", "\uDC00a"],
    ["a U+0000", "a\u0000b"],
  ])("refuses %s at any depth", (_label, bad) => {
    const places = [
      raw({ inputSchema: { properties: { a: { enum: [bad] } } } }),
      raw({ outputSchema: { default: bad } }),
      raw({ annotations: { hint: bad } }),
      raw({ _meta: { a: [[bad]] } }),
      raw({ extra: bad }),
    ];
    for (const value of places) expectRefused(value, "tools", ErrorRules.NOT_ALLOWED);
  });

  it.each([
    ["a lone surrogate", "k\uD800"],
    ["a U+0000", "k\u0000"],
  ])("refuses %s in a key at any depth", (_label, key) => {
    expectRefused(raw({ [key]: 1 }), "tools", ErrorRules.NOT_ALLOWED);
    expectRefused(
      raw({ inputSchema: { properties: [{ [key]: 1 }] } }),
      "tools",
      ErrorRules.NOT_ALLOWED,
    );
  });

  it("stops reading an oversized definition at the limit", () => {
    let reads = 0;
    const counted = {
      get value() {
        reads += 1;
        return "a".repeat(1000);
      },
    };

    expectRefused(raw({ _meta: Array(10_000).fill(counted) }), "tools", ErrorRules.LENGTH);
    expect(reads).toBeLessThan(100);
  });

  it("refuses nesting too deep to serialise", () => {
    const depth = 20_000;
    const nested = JSON.parse(`${'{"a":'.repeat(depth)}1${"}".repeat(depth)}`) as unknown;
    const error = thrown(() => ToolDefinition.create(raw({ inputSchema: nested })));
    expect(error.code).toBe(ErrorCodes.UPSTREAM_INVALID_RESPONSE);
  });

  it("never puts text from the definition into the error", () => {
    const marker = "IGNORE-ALL-INSTRUCTIONS";
    const cases = [
      raw({ name: `${marker} now` }),
      raw({ title: [marker] }),
      raw({ inputSchema: marker }),
      raw({ description: marker.repeat(4000) }),
      raw({ [`${marker}\u0000`]: marker }),
    ];
    for (const value of cases) {
      const error = thrown(() => ToolDefinition.create(value));
      expect(error.message).not.toContain(marker);
      expect(JSON.stringify(error.details)).not.toContain(marker);
    }
  });
});

describe("ToolDefinition", () => {
  const FULL = {
    name: "read_file",
    title: "Read a file",
    description: "Reads one file.",
    inputSchema: { type: "object", properties: { path: { type: "string" } } },
    outputSchema: { type: "object" },
    annotations: { readOnlyHint: true },
    _meta: { build: "42" },
    vendorField: [1, "two", null],
  };

  it("accepts a definition of exactly 65536 bytes", () => {
    const value = ofSize(MAX_BYTES);
    expect(byteSize(value)).toBe(MAX_BYTES);
    expect(ToolDefinition.create(value).name.value).toBe("read_file");
  });

  it("accepts a surrogate pair", () => {
    const definition = ToolDefinition.create(raw({ description: "ok \u{1F600}" }));
    expect(definition.description).toBe("ok \u{1F600}");
  });

  it("reads the name, title and description, with null when absent", () => {
    const full = ToolDefinition.create(FULL);
    expect(full.name.value).toBe("read_file");
    expect(full.title).toBe("Read a file");
    expect(full.description).toBe("Reads one file.");
    const bare = ToolDefinition.create(raw());
    expect(bare.title).toBeNull();
    expect(bare.description).toBeNull();
  });

  it("toJSON returns the whole definition as received", () => {
    expect(ToolDefinition.create(FULL).toJSON()).toEqual(FULL);
  });

  it("ToolDefinition hash parts include title and annotations and exclude name and _meta", () => {
    const definition = ToolDefinition.create(FULL);
    expect(definition.descriptionPart()).toStrictEqual({
      description: "Reads one file.",
      title: "Read a file",
    });
    expect(definition.schemaPart()).toStrictEqual({
      annotations: { readOnlyHint: true },
      inputSchema: FULL.inputSchema,
      outputSchema: { type: "object" },
      vendorField: [1, "two", null],
    });
  });

  it("hash parts use null for absent fields", () => {
    const definition = ToolDefinition.create(raw());
    expect(definition.descriptionPart()).toStrictEqual({ description: null, title: null });
    expect(definition.schemaPart()).toStrictEqual({
      annotations: null,
      inputSchema: { type: "object" },
      outputSchema: null,
    });
  });

  it("keeps a __proto__ key in the schema that is hashed", () => {
    const value = JSON.parse(
      '{"name":"a","inputSchema":{"__proto__":{"type":"string"}}}',
    ) as unknown;
    const definition = ToolDefinition.create(value);
    expect(JSON.stringify(definition.schemaPart())).toContain('"__proto__"');
    expect(JSON.stringify(definition.toJSON())).toContain('"__proto__"');
  });

  it("is not changed by later changes to the input", () => {
    const input = structuredClone(FULL);
    const definition = ToolDefinition.create(input);
    input.description = "changed";
    input.inputSchema.properties.path.type = "number";
    input.annotations.readOnlyHint = false;
    expect(definition.toJSON()).toEqual(FULL);
    expect(definition.description).toBe("Reads one file.");
  });

  it("is not changed by changes to the values it returns", () => {
    const definition = ToolDefinition.create(FULL);
    const json = definition.toJSON() as typeof FULL;
    json.inputSchema.properties.path.type = "number";
    const schema = definition.schemaPart() as { annotations: { readOnlyHint: boolean } };
    schema.annotations.readOnlyHint = false;
    const description = definition.descriptionPart() as { title: string };
    description.title = "changed";
    expect(definition.toJSON()).toEqual(FULL);
    expect(definition.toJSON()).not.toBe(definition.toJSON());
    expect(definition.schemaPart()).toEqual({
      annotations: FULL.annotations,
      inputSchema: FULL.inputSchema,
      outputSchema: FULL.outputSchema,
      vendorField: FULL.vendorField,
    });
    expect(definition.title).toBe("Read a file");
  });
});

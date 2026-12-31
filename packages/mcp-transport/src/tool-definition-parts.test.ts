import { describe, expect, it } from "vitest";
import { schemaPartOf } from "./tool-definition-parts.ts";

describe("schemaPartOf", () => {
  it("fills annotations and outputSchema with null when absent", () => {
    expect(schemaPartOf({ inputSchema: { type: "object" } })).toEqual({
      annotations: null,
      outputSchema: null,
      inputSchema: { type: "object" },
    });
  });

  it("keeps the annotations and outputSchema that are present", () => {
    const definition = { annotations: { readOnlyHint: true }, outputSchema: { type: "string" } };

    expect(schemaPartOf(definition)).toEqual(definition);
  });

  it("leaves out name, title, description and _meta", () => {
    const part = schemaPartOf({
      name: "search",
      title: "Search",
      description: "Finds things",
      _meta: { version: 1 },
    });

    expect(part).toEqual({ annotations: null, outputSchema: null });
  });

  it("keeps a field it does not know, so the field cannot change unseen", () => {
    expect(schemaPartOf({ execution: { taskSupport: "required" } })).toMatchObject({
      execution: { taskSupport: "required" },
    });
  });
});

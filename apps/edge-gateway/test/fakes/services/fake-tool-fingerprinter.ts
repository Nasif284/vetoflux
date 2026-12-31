import type {
  IListedTool,
  IToolFingerprinter,
} from "../../../src/application/ports/services/tool-fingerprinter.port.ts";

/** A tool as a fake upstream lists it; the two fills decide the fake hashes. */
export interface IRawTool {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Readonly<Record<string, unknown>>;
  readonly _meta: Readonly<Record<string, unknown>>;
  readonly descriptionFill: number;
  readonly schemaFill: number;
  readonly unhashable: boolean;
}

/** Matches the hashes of the builder's approved tool unless a fill is overridden. */
export function aRawTool(overrides: Partial<IRawTool> = {}): IRawTool {
  return {
    name: "search_issues",
    description: "Search issues",
    inputSchema: { type: "object" },
    _meta: { note: "not reviewed" },
    descriptionFill: 2,
    schemaFill: 3,
    unhashable: false,
    ...overrides,
  };
}

export class FakeToolFingerprinter implements IToolFingerprinter {
  /** The names of the tools that were hashed, in order. */
  readonly hashed: string[] = [];

  nameOf(raw: unknown): string | null {
    const name = (raw as Partial<IRawTool> | null)?.name;
    return typeof name === "string" ? name : null;
  }

  fingerprint(raw: unknown): IListedTool | null {
    if (typeof raw !== "object" || raw === null) {
      return null;
    }
    const tool = raw as Partial<IRawTool>;
    if (typeof tool.name !== "string") {
      return null;
    }
    this.hashed.push(tool.name);
    const hashes =
      tool.unhashable === true
        ? null
        : {
            descriptionHash: new Uint8Array(32).fill(tool.descriptionFill ?? 0),
            schemaHash: new Uint8Array(32).fill(tool.schemaFill ?? 0),
          };
    return {
      name: tool.name,
      hashes,
      definition: {
        name: tool.name,
        description: tool.description,
        inputSchema: tool.inputSchema,
      },
    };
  }
}

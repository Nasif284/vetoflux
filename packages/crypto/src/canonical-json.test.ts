import { describe, it, expect } from "vitest";
import { canonicalJson } from "./canonical-json.ts";
import { sha256 } from "./digest.ts";

const hex = (bytes: Uint8Array): string => Buffer.from(bytes).toString("hex");
const hashOf = (value: unknown): string => hex(sha256(canonicalJson(value)));
const double = (ieee754: string): number => Buffer.from(ieee754, "hex").readDoubleBE();

// RFC 8785 Appendix B, Table 1: IEEE 754 bits and their JSON text.
const numberVectors: [string, string][] = [
  ["0000000000000000", "0"],
  ["8000000000000000", "0"],
  ["0000000000000001", "5e-324"],
  ["8000000000000001", "-5e-324"],
  ["7fefffffffffffff", "1.7976931348623157e+308"],
  ["ffefffffffffffff", "-1.7976931348623157e+308"],
  ["4340000000000000", "9007199254740992"],
  ["c340000000000000", "-9007199254740992"],
  ["4430000000000000", "295147905179352830000"],
  ["44b52d02c7e14af5", "9.999999999999997e+22"],
  ["44b52d02c7e14af6", "1e+23"],
  ["44b52d02c7e14af7", "1.0000000000000001e+23"],
  ["444b1ae4d6e2ef4e", "999999999999999700000"],
  ["444b1ae4d6e2ef4f", "999999999999999900000"],
  ["444b1ae4d6e2ef50", "1e+21"],
  ["3eb0c6f7a0b5ed8c", "9.999999999999997e-7"],
  ["3eb0c6f7a0b5ed8d", "0.000001"],
  ["41b3de4355555553", "333333333.3333332"],
  ["41b3de4355555554", "333333333.33333325"],
  ["41b3de4355555555", "333333333.3333333"],
  ["41b3de4355555556", "333333333.3333334"],
  ["41b3de4355555557", "333333333.33333343"],
  ["becbf647612f3696", "-0.0000033333333333333333"],
  ["43143ff3c1cb0959", "1424953923781206.2"],
];

describe("canonicalJson", () => {
  it("canonicalJson refuses lone surrogates, NaN and Infinity", () => {
    const refused: unknown[] = [];
    for (const number of [NaN, Infinity, -Infinity]) {
      refused.push(number, { a: number }, [1, number], { a: [{ b: number }] });
    }
    for (const text of ["\ud83d", "\ude00", "a\ud83db", "\ude00\ud83d"]) {
      refused.push(text, { a: text }, [{ b: [text] }], { [text]: 1 }, { a: { [text]: 1 } });
    }

    for (const value of refused) {
      expect(() => canonicalJson(value), JSON.stringify(value)).toThrow(Error);
    }

    const pair = "\ud83d\ude00";
    expect(canonicalJson({ [pair]: pair })).toBe(`{"${pair}":"${pair}"}`);
  });

  it("canonicalJson matches the RFC 8785 appendix vectors", () => {
    for (const [bits, expected] of numberVectors) {
      expect(canonicalJson(double(bits)), bits).toBe(expected);
    }

    // The NaN and Infinity rows of the same table.
    for (const bits of ["7fffffffffffffff", "7ff0000000000000"]) {
      expect(() => canonicalJson(double(bits)), bits).toThrow(Error);
    }
  });

  it("canonicalJson turns the RFC 8785 sample input into its canonical UTF-8 bytes", () => {
    const input: unknown = JSON.parse(String.raw`{
      "numbers": [333333333.33333329, 1E30, 4.50,
                  2e-3, 0.000000000000000000000000001],
      "string": "\u20ac$\u000F\u000aA'\u0042\u0022\u005c\\\"\/",
      "literals": [null, true, false]
    }`);
    const expected =
      String.raw`{"literals":[null,true,false],` +
      String.raw`"numbers":[333333333.3333333,1e+30,4.5,0.002,1e-27],` +
      '"string":"\u20ac' +
      String.raw`$\u000f\nA'B\"\\\\\"/"}`;
    const expectedBytes = [
      "7b 22 6c 69 74 65 72 61 6c 73 22 3a 5b 6e 75 6c 6c 2c 74 72",
      "75 65 2c 66 61 6c 73 65 5d 2c 22 6e 75 6d 62 65 72 73 22 3a",
      "5b 33 33 33 33 33 33 33 33 33 2e 33 33 33 33 33 33 33 2c 31",
      "65 2b 33 30 2c 34 2e 35 2c 30 2e 30 30 32 2c 31 65 2d 32 37",
      "5d 2c 22 73 74 72 69 6e 67 22 3a 22 e2 82 ac 24 5c 75 30 30",
      "30 66 5c 6e 41 27 42 5c 22 5c 5c 5c 5c 5c 22 2f 22 7d",
    ]
      .join("")
      .replaceAll(" ", "");

    const result = canonicalJson(input);

    expect(result).toBe(expected);
    expect(hex(new TextEncoder().encode(result))).toBe(expectedBytes);
  });

  it("canonicalJson sorts keys by UTF-16 code units, not by locale", () => {
    const rfcSample = {
      "\u20ac": "Euro Sign",
      "\r": "Carriage Return",
      "\ufb33": "Hebrew Letter Dalet With Dagesh",
      "1": "One",
      "\ud83d\ude00": "Emoji: Grinning Face",
      "\u0080": "Control",
      "\u00f6": "Latin Small Letter O With Diaeresis",
    };
    const expected = [
      String.raw`"\r":"Carriage Return"`,
      '"1":"One"',
      '"\u0080":"Control"',
      '"\u00f6":"Latin Small Letter O With Diaeresis"',
      '"\u20ac":"Euro Sign"',
      '"\ud83d\ude00":"Emoji: Grinning Face"',
      '"\ufb33":"Hebrew Letter Dalet With Dagesh"',
    ].join(",");

    expect(canonicalJson(rfcSample)).toBe(`{${expected}}`);
    expect(canonicalJson({ ab: 4, aa: 3, "": 1, a: 2 })).toBe('{"":1,"a":2,"aa":3,"ab":4}');
    expect(canonicalJson({ a: 1, B: 2 })).toBe('{"B":2,"a":1}');
    // A rebuilt "sorted" object would still list integer-like keys in numeric order.
    expect(canonicalJson({ "9": 1, "10": 2 })).toBe('{"10":2,"9":1}');
  });

  it("the Vetoflux tool-fingerprint vectors give the expected description and schema hashes", () => {
    const fullDescription = { title: "Send email", description: "Send an email to one recipient." };
    const fullSchema = {
      outputSchema: { type: "object", properties: { messageId: { type: "string" } } },
      inputSchema: {
        type: "object",
        required: ["to", "body"],
        properties: {
          to: { type: "string", format: "email" },
          body: { type: "string", maxLength: 10000 },
        },
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
    };
    expect(hashOf(fullDescription)).toBe(
      "27858e84d2266042fc700d6b98a14bcaddca91bebfb5f98e2ebebd09b3be1459",
    );
    expect(hashOf(fullSchema)).toBe(
      "71c6649db5b301af2ef5ba571dd7fba7ad1c8150c9ac2aaa5b6c32af8a30fd18",
    );

    const minimalDescription = { title: null, description: null };
    const minimalSchema = {
      outputSchema: null,
      inputSchema: { type: "object" },
      annotations: null,
    };
    expect(hashOf(minimalDescription)).toBe(
      "4cfe8d8677bed48c5514f65c75a82241835b97c02d93101268361352440c4145",
    );
    expect(hashOf(minimalSchema)).toBe(
      "12dfc4a52a09f4596d4d3e4169f9ea4b0ef833d46ef9eca16c4f643369e2824f",
    );

    const unicodeDescription = {
      title: "Cafe\u0301",
      description: 'Zahlt \u20ac an \u201eM\u00fcller\u201c \ud83d\ude00\nLine 2\t"quoted"',
    };
    const unicodeSchema = {
      outputSchema: null,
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
      annotations: null,
    };
    expect(hashOf(unicodeDescription)).toBe(
      "f12c1440fd7aa6657d590e930dc1cf9386a93bae7d09f7cb2ef30a73f48d6ed3",
    );
    expect(hashOf(unicodeSchema)).toBe(
      "915e747db4d56a99356a1aaae057a5daf5bf24b4922d833bd433c92b83a242eb",
    );
  });

  it("canonicalJson refuses values that JSON cannot hold", () => {
    class Tool {
      name = "send";
    }
    const sparse: unknown[] = [];
    sparse[2] = 1;
    const values: [string, unknown][] = [
      ["undefined", undefined],
      ["a function", () => 1],
      ["a symbol", Symbol("s")],
      ["a bigint", 1n],
      ["a Date", new Date(0)],
      ["a Map", new Map([["a", 1]])],
      ["an object with toJSON", { toJSON: () => ({ a: 1 }) }],
      ["a class instance", new Tool()],
      ["a sparse array", sparse],
    ];

    for (const [name, value] of values) {
      expect(() => canonicalJson(value), name).toThrow(Error);
      expect(() => canonicalJson({ a: value }), `${name} as a property`).toThrow(Error);
      expect(() => canonicalJson([value]), `${name} in an array`).toThrow(Error);
    }
  });

  it("canonicalJson keeps array order and sorts objects inside arrays", () => {
    const input = [3, 1, [{ b: 2, a: 1 }, "z", "a"], { d: [{ f: null, e: true }], c: [] }];

    expect(canonicalJson(input)).toBe(
      '[3,1,[{"a":1,"b":2},"z","a"],{"c":[],"d":[{"e":true,"f":null}]}]',
    );
  });

  it('canonicalJson keeps a "__proto__" key from parsed JSON', () => {
    const input: unknown = JSON.parse('{"b":1,"__proto__":{"x":1}}');

    expect(canonicalJson(input)).toBe('{"__proto__":{"x":1},"b":1}');
  });

  it("canonicalJson does not normalise Unicode", () => {
    const composed = canonicalJson("\u00e9");
    const decomposed = canonicalJson("e\u0301");

    expect(composed).toBe('"\u00e9"');
    expect(decomposed).toBe('"e\u0301"');
    expect(composed).not.toBe(decomposed);
  });

  it("canonicalJson does not change its input", () => {
    const input = { b: [{ d: 1, c: 2 }, "z", "a"], a: { f: 3, e: 4 } };
    // JSON.stringify keeps insertion order, so a reordered key or element would show.
    const before = JSON.stringify(input);

    expect(canonicalJson(input)).toBe('{"a":{"e":4,"f":3},"b":[{"c":2,"d":1},"z","a"]}');
    expect(JSON.stringify(input)).toBe(before);
  });
});

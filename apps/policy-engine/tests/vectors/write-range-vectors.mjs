// Run: node apps/policy-engine/tests/vectors/write-range-vectors.mjs
import { writeFileSync } from "node:fs";
import { URL } from "node:url";

const values = {
  email: ["ravi.kumar+x@example.co.in", "jose\u0301@example.com", "a\u200b@example.com"],
  card: ["4111 1111 1111 1111", "4111-1111\u200b-1111-1111", "４１１１１１１１１１１１１１１１"],
  phone: ["+91 98765 43210"],
  in_pan: ["ABCPE1234F"],
  iban: ["GB82 WEST 1234 5698 7654 32"],
};
const surroundings = [
  ["", ""],
  ["😀 ", " 😀"],
  ["👨‍👩‍👧‍👦: ", ", ok"],
  ["हिन्दी ", " é"],
  ["e\u0301 \u{1f1ee}\u{1f1f3} (", ") \u{20000}"],
];

const vectors = Object.entries(values).flatMap(([kind, texts]) =>
  texts.flatMap((value) =>
    surroundings.map(([before, after]) => {
      const text = before + value + after;
      const start = before.length;
      const end = start + value.length;
      return { kind, text, start, end, cut: `${text.slice(0, start)}#${text.slice(end)}` };
    }),
  ),
);
writeFileSync(
  new URL("ranges-from-javascript.json", import.meta.url),
  `${JSON.stringify(vectors, null, 1)}\n`,
);

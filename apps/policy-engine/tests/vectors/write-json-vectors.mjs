// Run: node apps/policy-engine/tests/vectors/write-json-vectors.mjs
import { writeFileSync } from "node:fs";
import { URL } from "node:url";

const float64 = new DataView(new ArrayBuffer(8));
let seed = 20261231;

// A fixed seed, so running this again writes the same file.
function randomBits() {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return (seed ^ (seed >>> 15)) >>> 0;
}

function bitsOf(number) {
  float64.setFloat64(0, number);
  return float64.getBigUint64(0).toString(16).padStart(16, "0");
}

function randomNumber() {
  float64.setUint32(0, randomBits());
  float64.setUint32(4, randomBits());
  return float64.getFloat64(0);
}

function randomText() {
  const ranges = [0x7f, 0x7f, 0x7ff, 0xd7ff, 0x1ffff];
  return Array.from({ length: randomBits() % 12 }, () => {
    const point = randomBits() % ranges[randomBits() % ranges.length];
    return point >= 0xd800 && point <= 0xdfff ? "x" : String.fromCodePoint(point);
  }).join("");
}

// S2 refuses whole numbers that JavaScript cannot hold exactly and writes without an exponent.
function isReadable(number) {
  const isUnsafeInteger = Number.isInteger(number) && !Number.isSafeInteger(number);
  return Number.isFinite(number) && !(isUnsafeInteger && !JSON.stringify(number).includes("e"));
}

const numbers = [
  0,
  1,
  -1,
  0.1,
  1.5,
  1e-7,
  5e-324,
  1e21,
  1.7976931348623157e308,
  Number.MAX_SAFE_INTEGER,
  Number.MIN_SAFE_INTEGER,
  ...Array.from({ length: 200 }, randomNumber),
].filter(isReadable);
const texts = [
  "",
  '"\\/\b\f\n\r\t',
  "\u0000\u001f\u007f",
  "\u2028\u2029\ufeff",
  "é",
  "e\u0301",
  "😀",
  "__proto__",
  ...Array.from({ length: 100 }, randomText),
];

const vectors = {
  numbers: numbers.map((number) => ({ json: JSON.stringify(number), float64: bitsOf(number) })),
  texts: texts.map((text) => ({
    json: JSON.stringify(text),
    codePoints: Array.from(text, (character) => character.codePointAt(0)),
  })),
};
writeFileSync(
  new URL("json-from-javascript.json", import.meta.url),
  `${JSON.stringify(vectors, null, 1)}\n`,
);

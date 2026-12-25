import { UpstreamSyncFailures } from "../../../domain/enums/upstream-sync-failure.enum.ts";
import { UpstreamRequestError } from "../http/upstream-request-error.ts";

const MAX_DEPTH = 100;
const MAX_VALUES = 100_000;

/** Parses upstream JSON; refuses bad JSON, a duplicate key and too many values or levels. */
export function parseStrictJson(text: string): unknown {
  // Security: parsing blocks every other request, so the size is checked before it starts.
  if (isTooComplex(text)) {
    throw new UpstreamRequestError(UpstreamSyncFailures.TOO_LARGE);
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    // Security: no cause, because a JSON.parse error quotes the upstream's text.
    throw new UpstreamRequestError(UpstreamSyncFailures.INVALID_RESPONSE);
  }
  // Security: JSON.parse keeps the last duplicate; S1 could keep another and see a different tool.
  if (hasDuplicateKey(text)) {
    throw new UpstreamRequestError(UpstreamSyncFailures.INVALID_RESPONSE);
  }
  return value;
}

// Reads any text, valid JSON or not. Each value needs a comma or a bracket, so those are counted.
function isTooComplex(text: string): boolean {
  let depth = 0;
  let values = 1;
  for (let index = 0; index < text.length; index += 1) {
    switch (text[index]) {
      case "{":
      case "[":
        depth += 1;
        values += 1;
        break;
      case "}":
      case "]":
        depth -= 1;
        break;
      case ",":
        values += 1;
        break;
      case '"':
        index = closingQuote(text, index);
        break;
    }
    if (depth > MAX_DEPTH || values > MAX_VALUES) {
      return true;
    }
  }
  return false;
}

// Reads text that JSON.parse has accepted. A loop, so deep nesting cannot overflow the stack.
function hasDuplicateKey(text: string): boolean {
  // One entry per open container: the keys seen in an object, or null for an array.
  const containers: (Set<string> | null)[] = [];
  let isKeyNext = false;
  for (let index = 0; index < text.length; index += 1) {
    switch (text[index]) {
      case "{":
        containers.push(new Set());
        isKeyNext = true;
        break;
      case "[":
        containers.push(null);
        isKeyNext = false;
        break;
      case "}":
      case "]":
        containers.pop();
        isKeyNext = false;
        break;
      case ",":
        isKeyNext = containers.at(-1) !== null;
        break;
      case '"': {
        const end = closingQuote(text, index);
        const keys = containers.at(-1);
        if (isKeyNext && keys) {
          const quoted = text.slice(index, end + 1);
          // An escaped key is parsed first, because "a" and "\u0061" are the same key.
          const key = quoted.includes("\\") ? (JSON.parse(quoted) as string) : quoted.slice(1, -1);
          if (keys.has(key)) {
            return true;
          }
          keys.add(key);
          isKeyNext = false;
        }
        index = end;
        break;
      }
    }
  }
  return false;
}

function closingQuote(text: string, openingQuote: number): number {
  let index = openingQuote + 1;
  while (index < text.length && text[index] !== '"') {
    index += text[index] === "\\" ? 2 : 1;
  }
  return index;
}

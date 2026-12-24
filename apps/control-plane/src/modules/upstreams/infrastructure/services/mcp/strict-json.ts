import { UpstreamSyncFailures } from "../../../domain/enums/upstream-sync-failure.enum.ts";
import { UpstreamRequestError } from "../http/upstream-request-error.ts";

/** Parses upstream JSON; throws `UpstreamRequestError` for bad JSON or a duplicate key. */
export function parseStrictJson(text: string): unknown {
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
          // Parsed first, because "a" and "\u0061" are the same key.
          const key = JSON.parse(text.slice(index, end + 1)) as string;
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
  while (text[index] !== '"') {
    index += text[index] === "\\" ? 2 : 1;
  }
  return index;
}

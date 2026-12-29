import {
  UpstreamSyncFailures,
  type UpstreamSyncFailure,
} from "../../../domain/enums/upstream-sync-failure.enum.ts";
import type { IGuardedResponse } from "../http/guarded-https-transport.ts";
import { UpstreamRequestError } from "../http/upstream-request-error.ts";
import { invalidResponse } from "./json-rpc-messages.ts";

export const JSON_CONTENT_TYPE = "application/json";
export const EVENT_STREAM_CONTENT_TYPE = "text/event-stream";

export function checkStatus({ status }: IGuardedResponse): void {
  if (status < 200 || status > 299) {
    throw new UpstreamRequestError(failureOf(status));
  }
}

function failureOf(status: number): UpstreamSyncFailure {
  return status === 401 || status === 403
    ? UpstreamSyncFailures.CREDENTIAL_REJECTED
    : UpstreamSyncFailures.HTTP_STATUS;
}

/** The media type without its parameters, in lower case. */
export function contentTypeOf({ headers }: IGuardedResponse): string {
  return (headers["content-type"] ?? "").split(";", 1).join("").trim().toLowerCase();
}

export async function readText({ body }: IGuardedResponse): Promise<string> {
  const chunks: Uint8Array[] = [];
  for await (const chunk of body) {
    chunks.push(chunk);
  }
  try {
    // A byte order mark is kept, so the JSON parser refuses it.
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(Buffer.concat(chunks));
  } catch {
    throw invalidResponse();
  }
}

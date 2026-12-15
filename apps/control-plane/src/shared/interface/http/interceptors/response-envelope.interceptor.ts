import {
  Inject,
  Injectable,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { map, type Observable } from "rxjs";
import type { ApiResponse, PaginatedApiResponse } from "../responses/api-response.ts";

export const RESPONSE_ENVELOPE_KEY = "vetoflux:responseEnvelope";

/** What @Endpoint records for the interceptor; raw routes record nothing. */
export interface ResponseEnvelope {
  statusCode: number;
  message: string;
  list: boolean;
}

/** Wraps every @Endpoint result as `{ statusCode, message, data }` (lists add `meta`). */
@Injectable()
export class ResponseEnvelopeInterceptor implements NestInterceptor {
  readonly #reflector: Reflector;

  constructor(@Inject(Reflector) reflector: Reflector) {
    this.#reflector = reflector;
  }

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const envelope = this.#reflector.get<ResponseEnvelope | undefined>(
      RESPONSE_ENVELOPE_KEY,
      context.getHandler(),
    );
    if (envelope === undefined) {
      return next.handle();
    }
    return next.handle().pipe(map((result: unknown) => wrap(envelope, result)));
  }
}

function wrap(
  envelope: ResponseEnvelope,
  result: unknown,
): ApiResponse<unknown> | PaginatedApiResponse<unknown> {
  const { statusCode, message } = envelope;
  if (envelope.list) {
    // Security: a list without its page position is a bug; fail rather than answer half of it.
    if (!isPage(result)) {
      throw new Error("A list route returned something other than { data, meta }");
    }
    return { statusCode, message, data: result.data, meta: result.meta };
  }
  return result === undefined ? { statusCode, message } : { statusCode, message, data: result };
}

function isPage(value: unknown): value is Pick<PaginatedApiResponse<unknown>, "data" | "meta"> {
  return (
    typeof value === "object" &&
    value !== null &&
    "data" in value &&
    Array.isArray(value.data) &&
    "meta" in value &&
    typeof value.meta === "object" &&
    value.meta !== null
  );
}

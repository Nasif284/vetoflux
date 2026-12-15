import { Catch, type ArgumentsHost, type ExceptionFilter } from "@nestjs/common";
import { isDomainError } from "@vetoflux/errors";
import type { Logger } from "@vetoflux/logger";
import { toErrorResponse } from "./error-response.mapper.ts";

// The parts of Fastify's request and reply this filter uses, so it needs no Fastify types.
interface RequestWithId {
  id: string;
}
interface JsonReply {
  status(statusCode: number): JsonReply;
  send(payload: unknown): unknown;
}

/** Answers every error in the api.md shape and logs it once. */
@Catch()
export class GlobalErrorFilter implements ExceptionFilter {
  readonly #logger: Logger;

  constructor(logger: Logger) {
    this.#logger = logger;
  }

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const requestId = http.getRequest<RequestWithId>().id;
    const { status, body, unexpected } = toErrorResponse(exception, requestId);

    if (unexpected) {
      // Security: the stack and message go only to the redacting logger, never to the client.
      const err = exception instanceof Error ? exception : undefined;
      this.#logger.error(
        { request_id: requestId, err, thrown_type: typeof exception },
        "Unexpected error",
      );
    } else {
      // Known errors log `error_code` only (S4 redacts `code`: the OAuth code); causes may leak.
      const crash = crashBehind(exception);
      if (crash === undefined) {
        this.#logger.info({ request_id: requestId, error_code: body.error.code }, "Request failed");
      } else {
        // A crash-caused denial must not look like a 401. Security: cause type and code only.
        this.#logger.warn(
          { request_id: requestId, error_code: body.error.code, ...crash },
          "Request failed because of an underlying error",
        );
      }
    }

    http.getResponse<JsonReply>().status(status).send(body);
  }
}

function crashBehind(
  exception: unknown,
): { cause_type: string; cause_code: string | null } | undefined {
  if (!isDomainError(exception) || !(exception.cause instanceof Error)) {
    return undefined;
  }
  const cause = exception.cause;
  if (isDomainError(cause)) {
    return undefined;
  }
  const code: unknown = Reflect.get(cause, "code");
  return { cause_type: cause.constructor.name, cause_code: typeof code === "string" ? code : null };
}

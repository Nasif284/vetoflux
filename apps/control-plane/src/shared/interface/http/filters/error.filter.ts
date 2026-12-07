import { Catch, type ArgumentsHost, type ExceptionFilter } from "@nestjs/common";
import type { Logger } from "@vetoflux/logger";
import { toErrorResponse } from "./error-response.mapper.ts";

// The parts of Fastify's request and reply this filter uses. Declared here so the filter does
// not depend on Fastify's types directly.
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
      // A known error is normal traffic: the code is enough, and its cause may hold secrets.
      // `error_code`, not `code`: S4 redacts any `code` field, because that is the OAuth code.
      this.#logger.info({ request_id: requestId, error_code: body.code }, "Request failed");
    }

    http.getResponse<JsonReply>().status(status).send(body);
  }
}

import { Catch, type ArgumentsHost, type ExceptionFilter } from "@nestjs/common";
import { ErrorCodes, isDomainError } from "@vetoflux/errors";
import type { Logger } from "@vetoflux/logger";
import { toErrorResponse } from "./error-response.mapper.ts";

interface IRequestWithId {
  id: string;
}
interface IJsonReply {
  status(statusCode: number): IJsonReply;
  header(name: string, value: string): IJsonReply;
  send(payload: unknown): unknown;
}

@Catch()
export class GlobalErrorFilter implements ExceptionFilter {
  readonly #logger: Logger;

  constructor(logger: Logger) {
    this.#logger = logger;
  }

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const requestId = http.getRequest<IRequestWithId>().id;
    const { status, body, unexpected } = toErrorResponse(exception, requestId);

    if (unexpected) {
      const err = exception instanceof Error ? exception : undefined;
      this.#logger.error(
        { request_id: requestId, err, thrown_type: typeof exception },
        "Unexpected error",
      );
    } else {
      const crash = crashBehind(exception);
      if (crash === undefined) {
        this.#logger.info({ request_id: requestId, error_code: body.error.code }, "Request failed");
      } else {
        this.#logger.warn(
          { request_id: requestId, error_code: body.error.code, ...crash },
          "Request failed because of an underlying error",
        );
      }
    }

    const reply = http.getResponse<IJsonReply>();
    const retryAfter = retryAfterOf(exception);
    if (retryAfter !== undefined) {
      reply.header("Retry-After", String(retryAfter));
    }
    reply.status(status).send(body);
  }
}

function retryAfterOf(exception: unknown): number | undefined {
  if (!isDomainError(exception) || exception.code !== ErrorCodes.RATE_LIMITED) {
    return undefined;
  }
  return exception.retryAfterSeconds;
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

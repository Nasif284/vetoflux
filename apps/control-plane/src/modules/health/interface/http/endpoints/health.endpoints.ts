import { HttpStatus } from "@nestjs/common";
import { ErrorCodes } from "@vetoflux/errors";
import {
  Access,
  type EndpointOptions,
} from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import { LivenessResponseDoc, ReadinessResponseDoc } from "../schemas/readiness.response.ts";

export const HealthEndpoints = {
  liveness: {
    access: Access.PUBLIC,
    raw: true,
    status: HttpStatus.OK,
    response: LivenessResponseDoc,
    otherResponses: [
      {
        status: HttpStatus.SERVICE_UNAVAILABLE,
        type: LivenessResponseDoc,
        description: "Shutting down.",
      },
    ],
  },
  readiness: {
    access: Access.PUBLIC,
    raw: true,
    status: HttpStatus.OK,
    response: ReadinessResponseDoc,
    errors: [ErrorCodes.DEPENDENCY_UNAVAILABLE],
  },
} as const satisfies Record<string, EndpointOptions>;

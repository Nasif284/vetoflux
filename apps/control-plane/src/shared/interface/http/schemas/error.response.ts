import { ApiProperty, ApiPropertyOptional, ApiSchema } from "@nestjs/swagger";
import { ERROR_CODES, type ErrorCode, type ErrorDetail } from "@vetoflux/errors";
import type { ApiErrorBody, ApiErrorResponse } from "../responses/api-response.ts";

export class ErrorDetailResponse implements ErrorDetail {
  @ApiProperty({ type: String, description: "Path of the input that failed, for example `email`." })
  field!: string;

  @ApiProperty({
    type: String,
    description: "Name of the rule it failed, for example `maxLength`.",
  })
  rule!: string;
}

@ApiSchema({ name: "ErrorBody" })
export class ErrorBodyDoc implements ApiErrorBody {
  @ApiProperty({ type: String, enum: Object.keys(ERROR_CODES), enumName: "ErrorCode" })
  code!: ErrorCode;

  @ApiProperty({ type: String, nullable: true })
  ruleId!: string | null;

  @ApiProperty({ type: String, description: "Also in the `x-request-id` response header." })
  requestId!: string;

  @ApiProperty({ type: Boolean })
  retryable!: boolean;

  @ApiPropertyOptional({ type: [ErrorDetailResponse] })
  details?: ErrorDetailResponse[];
}

/** The error body every S4 route returns. */
export class ErrorResponse implements ApiErrorResponse {
  @ApiProperty({ type: Number, description: "The HTTP status, repeated in the body." })
  statusCode!: number;

  @ApiProperty({
    type: String,
    description: "Plain-language summary for logs; clients show their own copy.",
  })
  message!: string;

  @ApiProperty({ type: ErrorBodyDoc })
  error!: ErrorBodyDoc;
}

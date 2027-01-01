import { ApiProperty, ApiPropertyOptional, ApiSchema } from "@nestjs/swagger";
import { ERROR_CODES, type ErrorCode, type IErrorDetail } from "@vetoflux/errors";
import type { IApiErrorBody, IApiErrorResponse } from "./api-response.ts";

export class ErrorDetailResponse implements IErrorDetail {
  @ApiProperty({ type: String, description: "Path of the input that failed, for example `email`." })
  field!: string;

  @ApiProperty({
    type: String,
    description: "Name of the rule it failed, for example `maxLength`.",
  })
  rule!: string;

  @ApiPropertyOptional({
    type: "integer",
    minimum: 1,
    description: "Line of the problem inside the field's text, counted from 1.",
  })
  line?: number;

  @ApiPropertyOptional({
    type: "integer",
    minimum: 1,
    description: "Column of the problem in that line, counted from 1.",
  })
  column?: number;
}

@ApiSchema({ name: "ErrorBody" })
export class ErrorBodyDoc implements IApiErrorBody {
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

export class ErrorResponse implements IApiErrorResponse {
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

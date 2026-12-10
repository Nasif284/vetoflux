import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { ERROR_CODES, type ErrorCode, type ErrorDetail } from "@vetoflux/errors";

export class ErrorDetailResponse implements ErrorDetail {
  @ApiProperty({ type: String, description: "Path of the input that failed, for example `email`." })
  field!: string;

  @ApiProperty({
    type: String,
    description: "Name of the rule it failed, for example `maxLength`.",
  })
  rule!: string;
}

/** The error body every S4 route returns (`VetofluxErrorJSON` in `@vetoflux/errors`). */
export class ErrorResponse {
  @ApiProperty({ type: String, enum: Object.keys(ERROR_CODES), enumName: "ErrorCode" })
  code!: ErrorCode;

  @ApiProperty({
    type: String,
    description: "Plain-language summary for logs; clients show their own copy.",
  })
  message!: string;

  @ApiProperty({ type: String, nullable: true })
  rule_id!: string | null;

  @ApiProperty({ type: String, description: "Also in the `x-request-id` response header." })
  request_id!: string;

  @ApiProperty({ type: Boolean })
  retryable!: boolean;

  @ApiPropertyOptional({ type: [ErrorDetailResponse] })
  details?: ErrorDetailResponse[];
}

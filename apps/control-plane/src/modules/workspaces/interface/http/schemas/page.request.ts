import { IsOptional, IsString, Matches, MaxLength } from "class-validator";

// `?limit=50&cursor=…`. Query values are strings and are never converted implicitly, so `limit`
// is checked as digits here and its range (1–100) by the use case.
export class PageRequest {
  @IsOptional()
  @IsString()
  @Matches(/^[0-9]{1,3}$/)
  limit?: string;

  // decodeCursor checks the content.
  @IsOptional()
  @IsString()
  @MaxLength(64)
  cursor?: string;
}

import { IsOptional, IsString, MaxLength } from "class-validator";

// The length caps stop oversized input at the edge; WorkspaceSlug, WorkspaceName and TimeZone
// still check the content. Anything not listed here (status, created_by…) is refused.
export class CreateWorkspaceRequest {
  @IsString()
  @MaxLength(40)
  slug!: string;

  // 100 code points can be up to 400 UTF-16 units; WorkspaceName counts code points.
  @IsString()
  @MaxLength(400)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  time_zone?: string;
}

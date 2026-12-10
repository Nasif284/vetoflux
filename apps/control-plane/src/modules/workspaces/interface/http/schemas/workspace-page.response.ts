import { ApiProperty, ApiSchema } from "@nestjs/swagger";
import { type WorkspaceResponse, WorkspaceResponseDoc } from "./workspace.response.ts";

// One page of `GET /workspaces`. Pass `next_cursor` back as `?cursor=`; null on the last page.
export interface WorkspacePageResponse {
  items: WorkspaceResponse[];
  next_cursor: string | null;
}

// The OpenAPI description of the shape above; `implements` keeps the two in step.
@ApiSchema({ name: "WorkspacePageResponse" })
export class WorkspacePageResponseDoc implements WorkspacePageResponse {
  @ApiProperty({ type: [WorkspaceResponseDoc] })
  items!: WorkspaceResponseDoc[];

  @ApiProperty({ type: String, nullable: true })
  next_cursor!: string | null;
}

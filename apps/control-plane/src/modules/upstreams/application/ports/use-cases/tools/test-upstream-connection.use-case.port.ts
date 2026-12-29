import type { UserId } from "../../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { AuthType } from "../../../../domain/enums/auth-type.enum.ts";
import type { UpstreamKind } from "../../../../domain/enums/upstream-kind.enum.ts";
import type { UpstreamTransport } from "../../../../domain/enums/upstream-transport.enum.ts";
import type { ICredentialInput } from "../add-upstream.use-case.port.ts";

export interface ITestUpstreamConnectionInput {
  workspaceId: WorkspaceId;
  userId: UserId;
  kind: UpstreamKind;
  baseUrl: string;
  transport: UpstreamTransport;
  authType: AuthType;
  authHeaderName?: string;
  credential?: ICredentialInput;
}

export interface ITestUpstreamConnectionResult {
  toolCount: number;
  durationMs: number;
  transport: UpstreamTransport;
}

export interface ITestUpstreamConnection {
  execute(input: ITestUpstreamConnectionInput): Promise<ITestUpstreamConnectionResult>;
}

export const TEST_UPSTREAM_CONNECTION = Symbol("TestUpstreamConnection");

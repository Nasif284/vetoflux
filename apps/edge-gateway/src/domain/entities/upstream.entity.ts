import { AuthTypes, type AuthType } from "../enums/auth-type.enum.ts";
import { CredentialStates, type CredentialState } from "../enums/credential-state.enum.ts";
import type { ToolStatus } from "../enums/tool-status.enum.ts";
import { UpstreamKinds, type UpstreamKind } from "../enums/upstream-kind.enum.ts";
import { UpstreamStatuses, type UpstreamStatus } from "../enums/upstream-status.enum.ts";
import { UpstreamTransports, type UpstreamTransport } from "../enums/upstream-transport.enum.ts";
import { EdgeGatewayErrors } from "../errors/edge-gateway.errors.ts";

const SHA256_BYTES = 32;

/** An envelope that only the gateway's key can open. */
export interface ISealedCredential {
  readonly ciphertext: Uint8Array;
  readonly nonce: Uint8Array;
  readonly wrappedDek: Uint8Array;
  readonly kekId: string;
}

export interface IApprovedHashes {
  readonly descriptionHash: Uint8Array;
  readonly schemaHash: Uint8Array;
}

/** What a tool may do. The policy decides with these, so a label that is not set reads as true. */
export interface IToolLabels {
  readonly readsPrivate: boolean;
  readonly readsUntrusted: boolean;
  readonly sendsExternal: boolean;
  readonly writesData: boolean;
  /** The only one that loosens a rule, so it reads as false when it is not set. */
  readonly canReceivePii: boolean;
}

export interface ITool {
  readonly id: string;
  readonly name: string;
  readonly status: ToolStatus;
  readonly labels: IToolLabels;
  /** Null when no definition was ever approved. */
  readonly approved: IApprovedHashes | null;
}

export interface IUpstreamInput {
  readonly id: string;
  readonly name: string;
  readonly kind: UpstreamKind;
  readonly baseUrl: string | null;
  readonly transport: UpstreamTransport | null;
  readonly authType: AuthType;
  readonly authHeaderName: string | null;
  readonly status: UpstreamStatus;
  readonly credentialState: CredentialState;
  readonly credential: ISealedCredential | null;
  readonly credentialVersion: number;
  readonly tools: readonly ITool[];
}

export class Upstream {
  readonly id: string;
  readonly name: string;
  readonly kind: UpstreamKind;
  readonly baseUrl: string | null;
  readonly transport: UpstreamTransport | null;
  readonly authType: AuthType;
  readonly authHeaderName: string | null;
  readonly status: UpstreamStatus;
  readonly credentialState: CredentialState;
  readonly credential: ISealedCredential | null;
  readonly credentialVersion: number;
  readonly #tools: ReadonlyMap<string, ITool>;

  private constructor(input: IUpstreamInput) {
    this.id = input.id;
    this.name = input.name;
    this.kind = input.kind;
    this.baseUrl = input.baseUrl;
    this.transport = input.transport;
    this.authType = input.authType;
    this.authHeaderName = input.authHeaderName;
    this.status = input.status;
    this.credentialState = input.credentialState;
    this.credential = input.credential === null ? null : copyOfCredential(input.credential);
    this.credentialVersion = input.credentialVersion;
    this.#tools = toolsByName(input.tools);
  }

  static create(input: IUpstreamInput): Upstream {
    checkConnection(input);
    checkCredential(input);
    return new Upstream(input);
  }

  isRemoteMcp(): boolean {
    return this.kind === UpstreamKinds.MCP_REMOTE;
  }

  isDisabled(): boolean {
    return this.status === UpstreamStatuses.DISABLED;
  }

  /** Null means the tool is not in the config, which counts as held. */
  tool(name: string): ITool | null {
    return this.#tools.get(name) ?? null;
  }
}

function checkConnection({ kind, baseUrl, transport }: IUpstreamInput): void {
  if (kind !== UpstreamKinds.MCP_REMOTE) {
    return;
  }
  if (baseUrl === null) {
    throw EdgeGatewayErrors.configInvalid("a remote MCP upstream has no base URL");
  }
  if (transport === null || transport === UpstreamTransports.STDIO) {
    throw EdgeGatewayErrors.configInvalid("a remote MCP upstream has no HTTP transport");
  }
}

function checkCredential(input: IUpstreamInput): void {
  const { authType, authHeaderName, credentialState, credential, credentialVersion } = input;
  if (authType === AuthTypes.CUSTOM_HEADER && authHeaderName === null) {
    throw EdgeGatewayErrors.configInvalid("custom header auth has no header name");
  }
  // Security: a mismatch here could send a request without the credential it needs.
  if ((authType === AuthTypes.NONE) !== (credentialState === CredentialStates.NONE)) {
    throw EdgeGatewayErrors.configInvalid("auth type and credential state do not match");
  }
  if ((credentialState === CredentialStates.SEALED) !== (credential !== null)) {
    throw EdgeGatewayErrors.configInvalid("credential state and credential do not match");
  }
  if (credential !== null && (!Number.isInteger(credentialVersion) || credentialVersion < 1)) {
    throw EdgeGatewayErrors.configInvalid("a sealed credential has no valid version");
  }
}

function copyOfCredential(credential: ISealedCredential): ISealedCredential {
  return Object.freeze({
    ciphertext: Uint8Array.from(credential.ciphertext),
    nonce: Uint8Array.from(credential.nonce),
    wrappedDek: Uint8Array.from(credential.wrappedDek),
    kekId: credential.kekId,
  });
}

function toolsByName(tools: readonly ITool[]): ReadonlyMap<string, ITool> {
  const byName = new Map<string, ITool>();
  for (const { id, name, status, labels, approved } of tools) {
    // Security: with two entries, a disabled or held tool could be read as active.
    if (byName.has(name)) {
      throw EdgeGatewayErrors.configInvalid("an upstream has two tools with one name");
    }
    byName.set(
      name,
      Object.freeze({
        id,
        name,
        status,
        labels: Object.freeze({ ...labels }),
        approved: approved === null ? null : checkedHashes(approved),
      }),
    );
  }
  return byName;
}

function checkedHashes({ descriptionHash, schemaHash }: IApprovedHashes): IApprovedHashes {
  if (descriptionHash.length !== SHA256_BYTES || schemaHash.length !== SHA256_BYTES) {
    throw EdgeGatewayErrors.configInvalid("an approved tool hash is not 32 bytes");
  }
  return Object.freeze({
    descriptionHash: Uint8Array.from(descriptionHash),
    schemaHash: Uint8Array.from(schemaHash),
  });
}

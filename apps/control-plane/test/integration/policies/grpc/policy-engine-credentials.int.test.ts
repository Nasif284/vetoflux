import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inspect } from "node:util";
import { ServerCredentials, type ChannelCredentials } from "@grpc/grpc-js";
import { ConfigError } from "@vetoflux/config";
import { ErrorCodes } from "@vetoflux/errors";
import { createTestCertificate, type ITestCertificate } from "@vetoflux/testkit/mcp";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { PoliciesErrors } from "../../../../src/modules/policies/domain/errors/policies.errors.ts";
import { PolicyVersionNo } from "../../../../src/modules/policies/domain/value-objects/policy-version-no.value-object.ts";
import { GrpcPolicyValidator } from "../../../../src/modules/policies/infrastructure/services/grpc/grpc-policy-validator.ts";
import { policyEngineCredentials } from "../../../../src/modules/policies/infrastructure/services/grpc/policy-engine-credentials.ts";
import type { IPolicyEngineTlsFiles } from "../../../../src/shared/infrastructure/config/control-plane-config.ts";
import { LoopbackPolicyEngine } from "../../../fakes/policies/services/loopback-policy-engine.ts";
import { aRule, SCOPE_A, versionId } from "../policies-seed.ts";

const TIMEOUT_MS = 5_000;
const NOT_PEM = "planted-not-a-pem-content";
const VARIABLES = {
  ca: "POLICY_ENGINE_CA_FILE",
  certificate: "POLICY_ENGINE_CERTIFICATE_FILE",
  privateKey: "POLICY_ENGINE_PRIVATE_KEY_FILE",
} as const;
type FileName = keyof IPolicyEngineTlsFiles;
const FILE_NAMES: readonly FileName[] = ["ca", "certificate", "privateKey"];

let folder: string;
let server: ITestCertificate;
let client: ITestCertificate;
let stranger: ITestCertificate;
let otherHost: ITestCertificate;
let right: IPolicyEngineTlsFiles;
let running: { engine: LoopbackPolicyEngine; validator: GrpcPolicyValidator }[] = [];
let written = 0;

function aFile(content: string): string {
  written += 1;
  const path = join(folder, `file-${String(written)}`);
  writeFileSync(path, content, { mode: 0o600 });
  return path;
}

beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), "vetoflux-s4-tls-"));
  server = createTestCertificate(["localhost"]);
  client = createTestCertificate(["localhost"]);
  stranger = createTestCertificate(["localhost"]);
  otherHost = createTestCertificate(["policy-engine.internal"]);
  right = {
    ca: aFile(server.cert),
    certificate: aFile(client.cert),
    privateKey: aFile(client.key),
  };
});

afterAll(() => {
  rmSync(folder, { recursive: true, force: true });
});

afterEach(() => {
  for (const { engine, validator } of running) {
    validator.close();
    engine.stop();
  }
  running = [];
});

// Requires a client certificate signed by `client`, as the real policy engine does.
function mutualTls(certificate: ITestCertificate): ServerCredentials {
  return ServerCredentials.createSsl(
    Buffer.from(client.cert),
    [{ private_key: Buffer.from(certificate.key), cert_chain: Buffer.from(certificate.cert) }],
    true,
  );
}

async function connect(clientCredentials: ChannelCredentials, serverSide?: ServerCredentials) {
  const engine = await LoopbackPolicyEngine.start(0, serverSide);
  const validator = new GrpcPolicyValidator({
    address: `localhost:${String(engine.port)}`,
    credentials: clientCredentials,
    timeoutMs: TIMEOUT_MS,
  });
  running.push({ engine, validator });
  const validate = () =>
    validator.validate({
      requestId: "66666666-6666-4666-8666-666666666666",
      workspaceId: SCOPE_A.workspaceId,
      versionId: versionId(1),
      versionNo: PolicyVersionNo.create(1),
      rules: [aRule(1)],
    });
  return { engine, validate };
}

describe("policyEngineCredentials: the connection to the policy engine", () => {
  it("reaches a server that requires TLS and this client certificate", async () => {
    const { engine, validate } = await connect(policyEngineCredentials(right), mutualTls(server));

    await expect(validate()).resolves.toMatchObject({ isValid: true });

    expect(engine.received).toHaveLength(1);
  });

  async function assertRefused(
    files: IPolicyEngineTlsFiles,
    certificate: ITestCertificate,
  ): Promise<void> {
    const { engine, validate } = await connect(
      policyEngineCredentials(files),
      mutualTls(certificate),
    );

    await expect(validate()).rejects.toMatchObject({
      code: ErrorCodes.DEPENDENCY_UNAVAILABLE,
      message: PoliciesErrors.policyEngineUnavailable().message,
    });

    expect(engine.received).toEqual([]);
  }

  it("refuses a server whose certificate comes from another CA", async () => {
    await assertRefused({ ...right, ca: aFile(stranger.cert) }, server);
  });

  it("refuses a server certificate for another host name", async () => {
    await assertRefused({ ...right, ca: aFile(otherHost.cert) }, otherHost);
  });

  it("is refused with a client certificate the server's CA did not sign", async () => {
    const files = { ...right, certificate: aFile(stranger.cert), privateKey: aFile(stranger.key) };

    await assertRefused(files, server);
  });

  it("connects without TLS when there are no files", async () => {
    const { engine, validate } = await connect(policyEngineCredentials(null));

    await expect(validate()).resolves.toMatchObject({ isValid: true });

    expect(engine.received).toHaveLength(1);
  });
});

describe("policyEngineCredentials: files that cannot be used", () => {
  function assertConfigError(files: IPolicyEngineTlsFiles, expected: FileName): void {
    let thrown: unknown;
    try {
      policyEngineCredentials(files);
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(ConfigError);
    const variables = (thrown as ConfigError).problems.map((problem) => problem.variable);
    expect(variables).toContain(VARIABLES[expected]);
    expect(Object.values(VARIABLES)).toEqual(expect.arrayContaining(variables));
    const text = inspect(thrown, { depth: Infinity });
    const contents = [NOT_PEM, ...[server.cert, client.cert, client.key, stranger.key]];
    const lines = contents.flatMap((content) =>
      content.split("\n").filter((line) => line.length > 16 && !line.startsWith("-----")),
    );
    for (const line of lines) {
      expect(text).not.toContain(line);
    }
  }

  it.each(FILE_NAMES)("names the variable of a missing %s file", (name) => {
    assertConfigError({ ...right, [name]: join(folder, "does-not-exist") }, name);
  });

  it.each(FILE_NAMES)("names the variable of a %s file that is not PEM", (name) => {
    assertConfigError({ ...right, [name]: aFile(NOT_PEM) }, name);
  });

  it("refuses a private key that does not fit the certificate", () => {
    assertConfigError({ ...right, privateKey: aFile(stranger.key) }, "privateKey");
  });
});

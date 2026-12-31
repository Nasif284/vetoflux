import { GenericContainer, Wait, type StartedTestContainer } from "testcontainers";
import { RYUK_IMAGE } from "../postgres/postgres-image.ts";
import { newRandomPassword } from "../postgres/random-password.ts";
import { DEFAULT_STARTUP_TIMEOUT_MS } from "../postgres/start-postgres-options.ts";
import {
  CONTAINER_LABEL,
  DOCKER_UNAVAILABLE_MESSAGE,
  SESSION_ID,
  SESSION_LABEL,
} from "../postgres/start-postgres.ts";
import { buildAclFile } from "./acl-file.ts";
import { REDIS_IMAGE } from "./redis-image.ts";

export interface IStartedRedis {
  readonly adminUrl: string;
  readonly s4ControlUrl: string;
  readonly s1GatewayUrl: string;
  stop(): Promise<void>;
}

const REDIS_PORT = 6379;

const ACL_FILE = "/etc/redis/users.acl";

const NO_RUNTIME_MESSAGE = "Could not find a working container runtime strategy";

export async function startRedis(): Promise<IStartedRedis> {
  if (process.env["TESTCONTAINERS_RYUK_DISABLED"] === "true") {
    throw new Error("startRedis: TESTCONTAINERS_RYUK_DISABLED is set; the reaper must stay on");
  }

  // Security: pins the reaper image by digest; testcontainers would pull it by tag.
  process.env.RYUK_CONTAINER_IMAGE = RYUK_IMAGE;

  const passwords = {
    admin: newRandomPassword(),
    s4Control: newRandomPassword(),
    s1Gateway: newRandomPassword(),
  };
  const container = new GenericContainer(REDIS_IMAGE)
    .withLabels({ [CONTAINER_LABEL]: "redis", [SESSION_LABEL]: SESSION_ID })
    // Security: users come from a file, so no password shows up in the container's command.
    .withCopyContentToContainer([{ content: buildAclFile(passwords), target: ACL_FILE }])
    .withCommand(["redis-server", "--aclfile", ACL_FILE, "--save", "", "--appendonly", "no"])
    .withExposedPorts(REDIS_PORT)
    .withWaitStrategy(
      Wait.forAll([Wait.forListeningPorts(), Wait.forLogMessage("Ready to accept connections")]),
    )
    .withStartupTimeout(DEFAULT_STARTUP_TIMEOUT_MS);

  const started = await startContainer(container);
  const address = `${started.getHost()}:${String(started.getMappedPort(REDIS_PORT))}`;
  let stopping: Promise<void> | undefined;
  return {
    adminUrl: `redis://default:${passwords.admin}@${address}`,
    s4ControlUrl: `redis://s4_control:${passwords.s4Control}@${address}`,
    s1GatewayUrl: `redis://s1_gateway:${passwords.s1Gateway}@${address}`,
    stop(): Promise<void> {
      stopping ??= started.stop().then(() => undefined);
      return stopping;
    },
  };
}

async function startContainer(container: GenericContainer): Promise<StartedTestContainer> {
  try {
    return await container.start();
  } catch (error) {
    // Fail with a clear message instead of skipping: security tests must never be silently skipped.
    if (error instanceof Error && error.message === NO_RUNTIME_MESSAGE) {
      throw new Error(DOCKER_UNAVAILABLE_MESSAGE, { cause: error });
    }
    throw error;
  }
}

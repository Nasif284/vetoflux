import { resolve } from "node:path";

// From this file's folder, not the working directory, so tests find the files wherever they run.
export const REPO_ROOT = resolve(import.meta.dirname, "../../../..");

export const DOCKER_COMPOSE_FILE = resolve(REPO_ROOT, "docker-compose.yml");

/** Creates the four service databases and revokes CONNECT from PUBLIC, as in local dev. */
export const DATABASES_INIT_FILE = resolve(REPO_ROOT, "docker/postgres/init/01-databases.sql");

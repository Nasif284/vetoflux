import { resolve } from "node:path";

export const REPO_ROOT = resolve(import.meta.dirname, "../../../..");

export const DOCKER_COMPOSE_FILE = resolve(REPO_ROOT, "docker-compose.yml");

export const DATABASES_INIT_FILE = resolve(REPO_ROOT, "docker/postgres/init/01-databases.sql");

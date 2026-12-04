// Test helpers shared by every service. Only test code may import this package.
export {
  POSTGRES_IMAGE,
  startPostgres,
  type PostgresLogin,
  type StartedPostgres,
} from "./postgres.ts";

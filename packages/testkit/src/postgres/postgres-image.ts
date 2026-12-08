/**
 * The Postgres image every test container runs: tag and sha256 digest, so a re-pushed tag cannot
 * change it. Must equal the image in docker-compose.yml (checked by postgres-image.test.ts).
 */
export const POSTGRES_IMAGE =
  "postgres:16.16-alpine@sha256:f2f98726820d0342055351c6e9d36e705f5bfffb3dd53ff556325114b08afb6d";

/**
 * Testcontainers' reaper (Ryuk), which removes containers when the test process dies.
 * Testcontainers pulls it by tag; startPostgres pins it to this digest (spec Q14).
 * The digest is the multi-platform index of testcontainers/ryuk:0.14.0, the version
 * testcontainers 12.2.2 uses.
 */
export const RYUK_IMAGE =
  "testcontainers/ryuk:0.14.0@sha256:7c1a8a9a47c780ed0f983770a662f80deb115d95cce3e2daa3d12115b8cd28f0";

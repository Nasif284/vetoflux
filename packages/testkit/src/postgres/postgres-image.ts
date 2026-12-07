/**
 * The Postgres image every test container runs: tag and sha256 digest, so a re-pushed tag cannot
 * change it. Must equal the image in docker-compose.yml (checked by postgres-image.test.ts).
 */
export const POSTGRES_IMAGE =
  "postgres:16.16-alpine@sha256:f2f98726820d0342055351c6e9d36e705f5bfffb3dd53ff556325114b08afb6d";

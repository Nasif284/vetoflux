# Spec · testkit-postgres

Status: APPROVED 7 Dec 2026, all §11 recommendations accepted · Branch: `chore/testkit-postgres`
(from `main`, own PR, merged first; Q10) ·
Planned: 7 Dec 2026
Source: `docs/specs/s4-foundation.md` §11 F15 ("a `packages/testkit` Postgres helper first, in its
own spec, before step 12"), F16 (Testcontainers versions) and F11 (database logins);
`docs/tasks/CURRENT.md` step 12a.

**Goal:** a small, well-tested `packages/testkit` with one Postgres helper that starts the same
pinned Postgres image as local dev, creates the four service databases from the same init SQL,
creates least-privilege logins with random per-run passwords, runs the caller's migrations as the
migrator, and hands back one connection URL per login, so S4 (and later S3, S5) integration tests
can prove RLS and login rules against a real database.

**Out of scope:** fake MCP servers, attack scenarios and test agents (modules.md §10 `testkit`
row; later specs); Redis, Kafka and ClickHouse helpers; Python services (S2, S6 would use
testcontainers-python in their own spec); S4's `test/integration/global-setup.ts` and its
`test:integration` script (s4-foundation step 12 consumes this spec); the local login init script
and Terraform logins (F11, s4-foundation step 12 / week 5); any ORM, Prisma included; reusing a
container across runs (`withReuse`); per-test-file databases (Q8).

---

## 1. Human-review zones

| Path | Why |
|---|---|
| `packages/testkit/package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml` | CODEOWNERS / CLAUDE.md: new package, new dependencies, possible `allowBuilds` entries |
| `.dependency-cruiser.cjs` | CODEOWNERS: three new rules (§4.9) |
| `turbo.json` | CODEOWNERS: new `test:integration` task |
| `.github/workflows/ci.yml` | CODEOWNERS: integration job, only if Q6 says now |
| `package.json` (root) | CODEOWNERS: only if a root `test:integration` script is added (Q6) |
| `.github/CODEOWNERS` | Only if Q9 makes `packages/testkit/src/postgres/` a zone |
| `packages/testkit/src/postgres/create-login.ts` | Not a zone today. It decides which rights a test login has, which is what every RLS test relies on (Q9) |

Not touched: `packages/crypto`, `packages/auth`, any `migrations/`, any `*.proto`, `docker/`
(read only). Steps that touch a zone are marked **[HRZ]**.

## 2. Contracts touched

No HTTP endpoint, proto message, Kafka event, Redis key or table. The helper must reproduce these
documented rules, so they are its contract:

From `docs/plan/db/conventions.txt`, "Database logins (one per service, least privilege)":
- "`s4_app` | vf_control | Read and write its tables | Touch other databases; bypass row-level
  security" (and "Same" for `s3_app`, `s6_app`).
- "`*_migrator` | Each database | Change the schema | Used only by migration jobs, never by the
  running service".
- "Running services never own their tables. Owners can bypass row-level security, so only the
  migrator login owns them."
- "Migrations run as a separate job before the new version starts, using the `*_migrator` login,
  never at service startup."

From `docker/postgres/init/01-databases.sql`: the four databases `vf_control`, `vf_approvals`,
`vf_audit`, `vf_insights_meta`, and "REVOKE ALL ON DATABASE … FROM PUBLIC" ("each service login
must be granted CONNECT to its own database only").

From `docker-compose.yml`: `image: postgres:16.16-alpine@sha256:f2f98726820d0342055351c6e9d36e705f5bfffb3dd53ff556325114b08afb6d`.

From `docs/architecture/conventions.md` §7 and `.claude/rules/testing.md`: "Integration tests
(real Postgres/Redis/Kafka via Testcontainers, `packages/testkit`)". From `docs/plan/modules.md`
§10: "`testkit` | Fake MCP servers, attack scenarios, test agents | TypeScript, Python".

From `docs/specs/s4-foundation.md`: §4.11 "`checkDatabaseRole(prisma)` at startup: `current_user`
must not have `rolsuper` or `rolbypassrls`, and must not own any table in `public`"; §8 Prisma
and RLS tests 1–5; §4.14 "`test/integration/global-setup.ts` starting Postgres through
Testcontainers and applying migrations as the migrator"; F11 "migrations only GRANT to existing
roles".

## 3. File tree and what each file does

Packages are not services, so they have no Clean Architecture layers (same as `packages/config`:
flat `src/`). Each testkit area gets its own folder and its own subpath export, so importing the
Postgres helper never loads a future fake MCP server and the reverse (Q1).

```
packages/testkit/
  package.json            "@vetoflux/testkit", type module, private;
                          exports { "./postgres": "./src/postgres/index.ts" } (no "." export, Q1);
                          scripts: typecheck, lint, test (unit), test:integration
  tsconfig.json           same settings as packages/logger: erasableSyntaxOnly,
                          allowImportingTsExtensions; include src, test, vitest.config.ts
  vitest.config.ts        two projects: unit (src/**/*.test.ts), integration
                          (test/integration/**/*.int.test.ts); coverage per Q7
  src/
    postgres/
      index.ts                    exports startPostgres, createLogin, commandMigration,
                                  POSTGRES_IMAGE and the public types
      postgres-image.ts           POSTGRES_IMAGE: the tag + digest string, the one TS copy
      postgres-image.test.ts      drift test: equals the postgres image line in docker-compose.yml
      repo-paths.ts               absolute paths of docker-compose.yml and
                                  docker/postgres/init/01-databases.sql, from import.meta.dirname
      start-postgres-options.ts   StartPostgresOptions, LoginSpec, LoginKind types and
                                  validateStartPostgresOptions(): pure checks before any container
      start-postgres-options.test.ts
      connection-url.ts           buildConnectionUrl({ host, port, database, user, password }) with
                                  the URL API (encodes user and password; never string-joins)
      connection-url.test.ts
      random-password.ts          newRandomPassword(): 32 random bytes as 64 hex chars (Q3)
      random-password.test.ts
      create-login.ts             createLogin(adminUrl, { database, login }) → URL: creates one login
                                  with the fixed rights of its kind (§4.4). Uses pg (Q2)
      start-postgres.ts           startPostgres(options) → StartedPostgres (§4.3)
      command-migration.ts        commandMigration({ command, args, cwd, urlEnvVar, env, timeoutMs })
                                  → a migrate callback that spawns a process without a shell
  test/
    fixtures/
      exit-with-url.mjs           child process for command-migration tests: prints the URL it got,
                                  then exits 1
    integration/
      postgres/
        start-postgres.int.test.ts
        create-login.int.test.ts
        command-migration.int.test.ts   spawns a child; no Docker needed, but it is I/O, so not unit
```

Changes outside the package:
- `.dependency-cruiser.cjs`: three rules (§4.9) [HRZ].
- `turbo.json`: `test:integration` task (§4.10) [HRZ].
- `.github/workflows/ci.yml`: an `integration` job, if Q6 says now [HRZ].
- `apps/control-plane/package.json`: nothing in this spec. In s4-foundation step 12 it gets
  `"@vetoflux/testkit": "workspace:*"` in `devDependencies` and **no** `testcontainers` entry
  (F16 moved them here, §9).

## 4. Design

### 4.1 Public API

```ts
type LoginKind = "migrator" | "app";

interface LoginSpec {
  name: string;          // ^[a-z][a-z0-9_]{0,62}$, not "postgres", not "pg_*"
  kind: LoginKind;
  bypassRls?: boolean;   // app kind only; exists so tests can prove a service refuses such a login
}

interface StartPostgresOptions {
  database: string;                                   // e.g. "vf_control"; must exist after init
  logins: readonly LoginSpec[];
  migrate?: { as: string; run: (databaseUrl: string) => Promise<void> };  // `as` = a migrator login
  startupTimeoutMs?: number;                          // default Q11
}

interface StartedPostgres {
  readonly database: string;
  readonly adminUrl: string;                          // superuser, connected to `database`
  readonly urls: Readonly<Record<string, string>>;    // login name → URL; plain data for Vitest provide()
  urlFor(login: string): string;                      // throws on an unknown name, never undefined
  stop(): Promise<void>;                              // idempotent
}

startPostgres(options: StartPostgresOptions): Promise<StartedPostgres>;
createLogin(adminUrl: string, args: { database: string; login: LoginSpec }): Promise<string>;
commandMigration(args: {
  command: string; args: readonly string[]; cwd: string;
  urlEnvVar?: string;                                 // default "DATABASE_URL"
  env?: Readonly<Record<string, string>>;             // the only other variables the child sees
  timeoutMs?: number;                                 // default Q11
}): (databaseUrl: string) => Promise<void>;
```

- `urlFor` exists because `urls[name]` is `string | undefined` (`noUncheckedIndexedAccess`), and an
  `undefined` URL handed to a client could make it fall back to a `DATABASE_URL` from the
  developer's shell, which may be the local dev database.
- `createLogin` is exported on its own because Vitest's global setup runs in the main process and
  test files only receive plain data (`provide`/`inject`). A test that needs an extra login (for
  example one with `bypassRls`) creates it from `adminUrl` in the test file.
- The helper is ORM-agnostic: "apply migrations" is a callback. `commandMigration` is the common
  case (`prisma migrate deploy` for S4, likely S3), but nothing in testkit knows Prisma.

### 4.2 Validation before anything starts (`validateStartPostgresOptions`)

Pure, unit-tested, runs before Docker is touched, collects every problem and throws one `Error`
listing them (names only, like `ConfigError`):
- `database` matches `^[a-z][a-z0-9_]{0,62}$`.
- Each login name matches the same pattern, is not `postgres` and does not start with `pg_`.
- No duplicate login names.
- `bypassRls` only on `kind: "app"`.
- `migrate.as` names a declared login of `kind: "migrator"`. Security: migrations run as an app
  login would make it the table owner, which bypasses RLS (conventions.txt).
- `startupTimeoutMs`, `timeoutMs` are positive integers within a fixed range (Q11).

### 4.3 `startPostgres`, in order

1. Validate options (§4.2).
2. Generate a random superuser password and one per login (§4.6).
3. Start `new PostgreSqlContainer(POSTGRES_IMAGE)` with superuser `postgres`, the random password,
   database `postgres`, a label `vetoflux.testkit=postgres`, and
   `docker/postgres/init/01-databases.sql` copied to `/docker-entrypoint-initdb.d/` (§4.5). Wait
   until ready, within `startupTimeoutMs`.
4. As the superuser on `postgres`: check `database` exists. If not, fail ("database vf_controll
   does not exist"), so a typo never silently creates or uses another database.
5. For each login: `createLogin` (§4.4).
6. If `migrate` is set: `await migrate.run(urlFor(migrate.as))`.
7. Return the handle. `adminUrl` points at `database`.

If any step from 3 on fails, the container is stopped first and the error is rethrown. No partial
handle is ever returned. Errors from Docker being unavailable are rethrown with the message
"Docker is not available: integration tests need a running Docker daemon" and the original as
`cause`, so the run fails instead of skipping (CLAUDE.md rule 5).

### 4.4 Login kinds (`createLogin`)

Every login, both kinds:
```
CREATE ROLE <name> LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD <random>
GRANT CONNECT ON DATABASE <database> TO <name>
```
`bypassRls: true` swaps `NOBYPASSRLS` for `BYPASSRLS` (test-only negative case).

`migrator` also gets, while connected to `<database>`:
```
GRANT CREATE ON SCHEMA public TO <name>
```
so it can create (and therefore own) tables. Whether it also needs `CREATE ON DATABASE` (for
trusted extensions such as `citext`) is Q4.

`app` gets nothing more. Table rights come from the migrations' GRANTs (F11). On Postgres 16 the
`public` schema already gives `USAGE` to everyone and `CREATE` to no one but its owner.

How the SQL is built. DDL cannot take bind parameters, and CLAUDE.md allows "parameters only".
So the TS code never joins strings: it asks Postgres to quote, with bound values, and then runs the
result:
```sql
SELECT format('CREATE ROLE %I LOGIN NOSUPERUSER ... PASSWORD %L', $1::text, $2::text)
```
`%I` quotes an identifier and `%L` a literal, inside Postgres. Names are also checked by the §4.2
pattern first, so there are two independent guards. `createLogin` refuses an existing role name
(the `CREATE ROLE` error is rethrown, never turned into `ALTER ROLE`), so a test cannot silently
reset another test's login. Its error message names the login, never the password.

Relation to F11: locally the logins are created by a `docker/postgres/init/` script (not written
yet; s4-foundation step 12) and in AWS by Terraform. The rights above are the reference both must
match (Q5).

### 4.5 One source of truth for the image and the databases

- **Image.** `POSTGRES_IMAGE` in `postgres-image.ts` holds
  `postgres:16.16-alpine@sha256:f2f98726820d0342055351c6e9d36e705f5bfffb3dd53ff556325114b08afb6d`.
  `postgres-image.test.ts` reads `docker-compose.yml` as text, finds exactly one
  `image: postgres:…` line, and asserts it equals the constant. Changing one without the other
  fails the normal `test` run (unit project, no Docker). No YAML parser is needed. Making compose
  read the constant instead (an env file) would add a variable every developer must set in `.env`,
  so the test is the simpler guard. A future Python helper can use the same drift test.
- **Databases.** The container runs the same `01-databases.sql` as local dev, so tests see the
  same four databases with `CONNECT` revoked from `PUBLIC`. Only that file is copied (an explicit
  list), not the whole `init/` folder: the F11 login script that will join that folder needs
  passwords from `.env`, which the test container does not have (Q5).

### 4.6 Passwords and URLs

- Every password, superuser included, is `newRandomPassword()`: 32 bytes from
  `node:crypto.randomBytes`, hex-encoded (only `0-9a-f`, so nothing needs escaping). New for every
  run and every login. Never written to disk by testkit, never committed, never logged (Q3 on
  `packages/crypto`).
- Why random and not a fixed "test": Docker publishes the mapped port, by default on every host
  interface, so other processes, and possibly the LAN, can reach it while tests run (Q12).
  `@testcontainers/postgresql`'s default password is `test`, so it is always overridden.
- URLs are built by `buildConnectionUrl` with the `URL` API: `postgresql://user:password@host:port/db`.
  The host and port come from the started container (`getHost()`, `getMappedPort(5432)`).
- URLs are returned as plain strings, because Vitest's `provide()` only carries plain data and
  `Secret` is a class (Q13). testkit itself never logs and has no logger; `no-console` stays on.

### 4.7 `commandMigration`

- `child_process.spawn(command, args, { cwd, shell: false, env })`: no shell, so an argument with
  `;` or `$(…)` is passed literally.
- The child's environment is **only** `env` from the caller plus `{ [urlEnvVar]: databaseUrl }`,
  set last. Security: a `DATABASE_URL` in the developer's shell (pointing at local dev, or worse)
  can never reach the migration, because the parent environment is not inherited. The caller
  passes `PATH` (and anything else the tool needs) on purpose.
- stdout and stderr are collected. On a non-zero exit, a spawn error (command not found) or
  `timeoutMs` (the child is killed), it throws an `Error` with the exit code or reason and the
  collected output, with every occurrence of the password and of the full URL replaced by
  `[redacted]`. On success the output is dropped.

### 4.8 How S4 uses it (example for s4-foundation step 12, not built here)

```ts
// apps/control-plane/test/integration/global-setup.ts
const postgres = await startPostgres({
  database: "vf_control",
  logins: [{ name: "s4_migrator", kind: "migrator" }, { name: "s4_app", kind: "app" }],
  migrate: {
    as: "s4_migrator",
    run: commandMigration({ command: "pnpm", args: ["exec", "prisma", "migrate", "deploy"],
                            cwd: appRoot, env: { PATH: process.env.PATH ?? "" } }),
  },
});
project.provide("postgres", { adminUrl: postgres.adminUrl, urls: postgres.urls });
return () => postgres.stop();
```
The §8 "Prisma and RLS" tests then use `urls.s4_app` (must start), `urls.s4_migrator` (owner,
must be refused), `adminUrl` (superuser, must be refused) and a `bypassRls` login made with
`createLogin` (must be refused). The exact Vitest 5 global-setup signature is checked in step 12.

### 4.9 Layer rules (`.dependency-cruiser.cjs`)

| Rule | From | To | Why |
|---|---|---|---|
| `production-not-testkit` | `^apps/[^/]+/src/`, `^packages/(?!testkit/)[^/]+/src/` | `^packages/testkit/`, `node_modules/@vetoflux/testkit` | Test tooling (superuser URLs, login creation) never ships |
| `testcontainers-only-in-testkit` | anything not under `^packages/testkit/` | `node_modules/(testcontainers\|@testcontainers)` | One place starts containers, so every test uses the pinned image and the same login rules |
| `testkit-orm-agnostic` | `^packages/testkit/` | `node_modules/(@prisma\|prisma)` | F16: Prisma must not become a testkit dependency |

depcruise excludes `*.test.ts`, so a unit test beside a file in `src/` importing testkit is not
seen. Unit tests have no I/O, so there is no reason to do that; reviewers watch for it.
`testkit` is only ever a `devDependency` of an app.

### 4.10 Turbo and CI
- `turbo.json`: `"test:integration": { "dependsOn": ["^typecheck", "generate"], "cache": false }`.
  Not cached: the result depends on Docker and a fresh container, not only on the inputs.
- The existing CI `node` job already runs testkit's unit tests (`turbo run … test`), including
  the image drift test.
- Integration tests need Docker. GitHub's `ubuntu-24.04` runners have it. Whether a CI
  `integration` job is added now or with the foundation PR is Q6.

## 5. Step list (one commit each)

Commit format: `<area>: <what> (spec: testkit-postgres)`. **[DEP]** = needs approval in §9 first.

1. **testkit: package skeleton and the pinned image** [HRZ: package.json, lockfile,
   pnpm-workspace.yaml if pnpm asks about build scripts] [DEP]. `package.json` with the
   `./postgres` export and scripts, `tsconfig.json`, `vitest.config.ts`, `repo-paths.ts`,
   `postgres-image.ts` and its drift test (written first, failing on purpose against a wrong
   value, then fixed). Installs `testcontainers`, `@testcontainers/postgresql` (F16) and `pg`,
   `@types/pg` (Q2).
   Also adds `packages/testkit/src/postgres/` to CODEOWNERS and CLAUDE.md (Q9) [HRZ].
2. **testkit: option validation and connection URLs.** `start-postgres-options.ts`,
   `connection-url.ts`; tests first (§8 unit 1–10).
3. **testkit: random passwords** (Q3). `random-password.ts` and test.
4. **testkit: startPostgres without logins.** Container, init file copy, label, superuser
   password, database existence check, `stop()`, Docker-unavailable error; integration tests
   first (§8 integration 1–5). Check here (do not guess) the testcontainers 12 points in Q12 and
   §7 (digest pull, file copy, debug logging of env).
5. **testkit: createLogin and the logins option.** Login kinds, `format()` quoting, refusal of
   existing names; integration tests first (§8 integration 6–15).
6. **testkit: migrate callback and commandMigration.** Stop-on-failure path, redacted output, no
   inherited env; tests first (§8 integration 16–22).
7. **depcruise: testkit rules** [HRZ: `.dependency-cruiser.cjs`]. The three §4.9 rules, with
   negative checks by hand.
8. **turbo: test:integration task** [HRZ: `turbo.json`] (+ root script if Q6).
9. **ci: integration job** [HRZ: `.github/`]. Only if Q6 says now.
10. **docs: point S4 at testkit.** s4-foundation §9 and F16 (Testcontainers now belong to
    `packages/testkit`; control-plane gets `@vetoflux/testkit` as a dev dependency), §4.14, step
    12 wording; `docs/tasks/CURRENT.md` step 12a ticked.
11. Not a commit: `/review`, then `/ship-check`, then the PR (or continue in the foundation PR,
    Q10). Then s4-foundation step 12.

## 6. Threat notes

| What an attacker or a buggy agent could do | Defence |
|---|---|
| Import the test helper (superuser URL, login creation) into production code | `production-not-testkit` depcruise rule; testkit is a `devDependency` only; no `.` export to import by accident |
| Tests pass against a database looser than production (trust auth, app login as superuser or owner, open `CONNECT`), so RLS bugs are never caught | Same pinned image, same `01-databases.sql`, password auth on, app logins `NOSUPERUSER NOBYPASSRLS`, migrations only as a migrator; integration tests prove each of these rights |
| A buggy agent "fixes" a failing RLS test by giving the app login more rights in testkit | Rights are fixed per kind in one file with no option to widen them except `bypassRls`, whose only purpose is a negative test; tests assert the app login's attributes; Q9 proposes a review zone |
| Start some other Postgres image in a test, or a re-pushed tag | Digest pin; one TS constant; drift test against compose; `testcontainers-only-in-testkit` rule |
| Reach the test database from the network during a run (default password `test`) | Random 256-bit password per login and per run, superuser included; bind to 127.0.0.1 if testcontainers allows it (Q12) |
| Leak passwords or URLs through logs, CI output or error messages | testkit never logs; errors name logins, not passwords; `commandMigration` redacts the password and URL from child output; `DEBUG=testcontainers*` is never set in CI (step 4 checks whether it would print container env, which holds `POSTGRES_PASSWORD`) |
| SQL injection through a login or database name in DDL | Name pattern check before start, then Postgres `format(%I, %L)` with bound parameters; no string joining in TS |
| Migrations run against the developer's local or a real database because `DATABASE_URL` is set in the shell | The child gets only the caller's explicit `env` plus the container URL, set last |
| Shell injection through migration command arguments | `spawn` with `shell: false` and an argument array |
| A test resets another test's login | `createLogin` refuses an existing role; never `ALTER ROLE` |
| Containers left running (open port, data) after a crash | Testcontainers' reaper (Ryuk) removes them when the process dies; `stop()` in teardown; label for manual clean-up. The reaper image itself is pulled by tag, not digest (Q14) |
| Integration tests silently skipped when Docker is missing, so security tests never run | Helper throws a clear error; no skip logic; CI job (Q6) |

## 7. Failure behaviour

| Situation | Behaviour |
|---|---|
| Invalid options (bad name, duplicate, `migrate.as` not a migrator) | Throws before Docker is touched, listing every problem by name |
| Docker not running or unreachable | Throws "Docker is not available …" with the cause; the run fails, nothing is skipped |
| Image pull fails or the digest does not match | Docker refuses; the error is rethrown; no fallback to another tag |
| Container not ready within `startupTimeoutMs` | Container stopped, timeout error thrown |
| `database` does not exist after init | Container stopped, error names the database |
| Login creation fails (existing name, SQL error) | Container stopped, error names the login, never the password |
| `migrate.run` throws or the command exits non-zero, cannot start, or passes `timeoutMs` | Child killed if running, container stopped, error with exit code and redacted output |
| `urlFor` with an unknown login | Throws; never returns `undefined` |
| `stop()` called twice, or after a failed stop | Second call is a no-op; a failed stop is rethrown once |
| Process crashes mid-run | Ryuk removes the container |

## 8. Test list (unhappy paths first)

Unit (`src/postgres/*.test.ts`, no Docker)
1. `rejects a login name that is not lowercase letters, digits and underscores` (`s4_app"; DROP ROLE x; --`, `S4_App`, empty, 64 characters)
2. `rejects the login names postgres and pg_anything`
3. `rejects duplicate login names`
4. `rejects bypassRls on a migrator login`
5. `rejects migrate.as that is not a declared login`
6. `rejects migrate.as that names an app login`
7. `rejects a database name outside the pattern`
8. `reports every invalid option at once, by name only`
9. `connection URL percent-encodes user and password and keeps host, port and database`
10. `connection URL builder refuses an empty password`
11. `random password is 64 lowercase hex characters`
12. `two random passwords differ`
13. `POSTGRES_IMAGE has a tag and a sha256 digest`
14. `POSTGRES_IMAGE equals the postgres image in docker-compose.yml` (exactly one match)

Integration (`test/integration/postgres/`, Docker)
1. `fails with a clear error when Docker is not reachable` (points the client at a bad host; mechanism checked in step 4)
2. `fails and stops the container when the database does not exist` (container gone, found by label)
3. `connecting as the superuser with a wrong password is refused` (password auth is on, not trust)
4. `creates the four databases from 01-databases.sql and PUBLIC has no CONNECT on them`
5. `runs Postgres 16.16` (`server_version`)
6. `an app login cannot connect to another service's database`
7. `an app login is not superuser, cannot bypass RLS, create roles, create databases or replicate`
8. `an app login cannot create a table in public`
9. `a migrator login can create a table in public and owns it`
10. `a migrator login is not superuser and cannot bypass RLS`
11. `a login with bypassRls has rolbypassrls = true`
12. `createLogin refuses a role name that already exists and does not change its password`
13. `a failed createLogin error does not contain the password`
14. `each URL connects as its own login to the requested database` (`current_user`, `current_database()`)
15. `every login gets a different password`
16. `stops the container when migrate throws, and rethrows the error`
17. `commandMigration: a non-zero exit throws with the exit code and output, password and URL redacted`
18. `commandMigration: a missing command throws instead of hanging`
19. `commandMigration: a child that passes timeoutMs is killed and the call throws`
20. `commandMigration: the child does not see a DATABASE_URL from the parent environment`
21. `commandMigration: an argument containing ; is passed literally (no shell)`
22. `migrate runs as the migrator: tables it creates are owned by the migrator`
23. `urlFor throws on an unknown login`
24. `stop is idempotent and the port refuses connections afterwards`

## 9. New dependencies (each needs approval)

All pinned exactly, in `packages/testkit` `dependencies` (they are what testkit is made of; an
app depends on testkit only as a `devDependency`).

| Dependency | Status | Why | Maintenance (check release dates before approving) |
|---|---|---|---|
| `testcontainers` 12.2.2 | **Approved in F16 for control-plane; moves here.** Not added to control-plane | Docker container lifecycle, reaper | testcontainers org, active |
| `@testcontainers/postgresql` 12.2.2 | **Approved in F16; moves here** | Postgres container with readiness wait | testcontainers org, active (same repo and release train) |
| `pg` (node-postgres) | **New, Q2** | Run the login SQL and let testkit's own tests prove each URL over TCP. A driver, not an ORM. Prisma 7's `@prisma/adapter-pg` already pulls it in, so pin the same version to keep one copy in the lockfile | Brian Carlson and contributors; active for over a decade |
| `@types/pg` (dev) | **New, Q2** | `pg` ships no types | DefinitelyTyped; active |

Transitive install scripts: Testcontainers reaches Docker through `dockerode`, whose SSH support
(`ssh2`, optional `cpu-features`) has install scripts. pnpm 12 lists them at install time; the
recommendation is `false` in `allowBuilds` (they work without the optional native code, and local
Docker needs no SSH). Confirm the exact list at install time; do not guess.
`minimumReleaseAge` (2 days) and `trustPolicy: no-downgrade` apply; if either blocks a version,
stop and ask.

Not a dependency: Prisma (F16: must not become a testkit dependency; `testkit-orm-agnostic` rule).

## 10. Verification per step

- Every step: `pnpm turbo run typecheck lint test --filter=@vetoflux/testkit` and `pnpm depcruise`.
- Steps 4–6: also `pnpm --filter @vetoflux/testkit test:integration` with Docker running.
- Step 7: negative checks by hand, never committed: a file in `apps/control-plane/src/` importing
  `@vetoflux/testkit/postgres` fails `production-not-testkit`; a file in `apps/control-plane/test/`
  importing `testcontainers` fails `testcontainers-only-in-testkit`; a testkit file importing
  `@prisma/client` fails `testkit-orm-agnostic`.
- Step 1 negative check: change one digest character in `postgres-image.ts`; the drift test fails.
- Paste every result (CLAUDE.md rule 4).

## 11. Open questions

**Decided 7 Dec 2026: every recommendation below is accepted.** In short: Q1 subpath exports only;
Q2 `pg` + `@types/pg` pinned to the version Prisma uses; Q3 `node:crypto.randomBytes` for throwaway
test passwords, with a `Security:` comment; Q4 migrator gets CONNECT + `CREATE ON SCHEMA public`;
Q5 this spec's §4.4 is the reference, and s4-foundation step 12 writes the local login init script
to match it; Q6 CI integration job now (steps 8–9) and a root `test:integration` script; Q7 70%
coverage gates as described; Q8 S4 integration files run one at a time; Q9 `packages/testkit/src/postgres/`
joins the review zone in CODEOWNERS and CLAUDE.md (in step 1); Q10 own branch and PR, merged first;
Q11 120 s defaults; Q12 bind to 127.0.0.1 if testcontainers 12 allows it (checked in step 4);
Q13 plain string URLs; Q14 pin the Ryuk image by digest, never disable it.

**Found while implementing (steps 4–9), checked in the testcontainers 12.2.2 source:**
- Q12: no. `withExposedPorts` takes only container and host port, and every binding is
  published on all interfaces. The random passwords are the defence, as planned.
- Q14: `RYUK_CONTAINER_IMAGE`, read lazily when the reaper starts. `startPostgres` sets it to
  `RYUK_IMAGE` (`testcontainers/ryuk:0.14.0@sha256:7c1a…28f0`, the multi-platform index), so every
  caller gets the pin, not only CI. An integration test checks the running reaper's image.
- §7 debug logging: testcontainers' own `DEBUG=testcontainers*` lines name only the image. Its
  Docker client (`docker-modem`) logs full request bodies under `DEBUG=modem`, so `DEBUG=modem`
  or `DEBUG=*` would print `POSTGRES_PASSWORD`. The CI job says never to set `DEBUG`.
- The module's default health check puts the password in the container's command line;
  `startPostgres` replaces it with `pg_isready`, which needs none.
- §8 integration 1: a bad `DOCKER_HOST` cannot simulate "Docker unavailable" on Linux, because
  testcontainers then falls back to `/var/run/docker.sock`. It is a unit test that mocks the
  container start with testcontainers' own "Could not find a working container runtime
  strategy" error.
- Login SQL: the `format()` template is a bound parameter too, so no SQL text is built in TS.

Q1. **Package exports.** Subpath exports only (`@vetoflux/testkit/postgres`, later `/mcp`,
    `/agents`), no `.` root export? Recommendation: yes. Each area pulls in heavy and different
    dependencies; subpaths keep them apart, and depcruise already follows subpath exports.

Q2. **Driver for the login SQL.** (a) `pg` + `@types/pg` in testkit (recommended): plain, well
    known, and testkit's own tests need a TCP client anyway to prove each URL and password works.
    (b) No new dependency: run `psql` inside the container through Testcontainers `exec`. Then
    passwords travel as command arguments (visible to Testcontainers' debug log), quoting needs a
    shell script, and the tests cannot prove the URLs from the host.

Q3. **Random passwords without `packages/crypto`.** CLAUDE.md says crypto only through
    `packages/crypto`, which does not exist yet (sign-in step 2 builds "random token"). Is
    `node:crypto.randomBytes(32)` acceptable in testkit for throwaway test passwords?
    Recommendation: yes, with a `Security:` comment. It generates random bytes and implements no
    algorithm. Optionally switch to `packages/crypto`'s random token once it exists.

Q4. **Migrator rights.** Neither the plan docs nor F11 list the exact rights of `*_migrator`.
    Recommendation: `CONNECT` on its database and `CREATE ON SCHEMA public` now. Add
    `CREATE ON DATABASE` only when a migration needs a trusted extension (`citext` in sign-in
    step 21), and change testkit, the local init script and Terraform together. Or should the
    migrator own the database or the `public` schema instead?

Q5. **Keeping test logins and the F11 local login script in step.** F11's init script does not
    exist yet and needs `.env` passwords, so the test container copies only `01-databases.sql`.
    Recommendation: §4.4 of this spec is the reference for login rights; the S4 step 12 init
    script and later Terraform must match it, and review checks that. Alternative: one shared
    `docker/postgres/create-login.sql` (psql variables) used by both the init script and testkit
    through `exec`, which brings back the Q2(b) drawbacks. Also: which spec writes the local login
    script? It is not in the s4-foundation step list today.

Q6. **CI now or later.** Recommendation: now (steps 8–9), as an `integration` job running
    `pnpm turbo run test:integration` on `ubuntu-24.04`, so testkit's own tests and S4's
    "refuse to start as owner or BYPASSRLS" tests are checked on every PR from the foundation PR
    on. Also add a root `test:integration` script (root `package.json`, a zone)? Note: anonymous
    Docker Hub pulls are rate-limited; image caching can wait until it bites.

Q7. **Coverage gate.** The container code (`start-postgres.ts`, `create-login.ts`,
    `command-migration.ts`) is covered only by integration tests. Recommendation: the unit `test`
    run gates 70% on the pure files only, and `test:integration` gates 70% on all of `src/`. Or
    one gate on the integration run only?

Q8. **Test isolation.** One container per run, shared by every integration test file in an app.
    Tests that create logins or tables can collide when files run in parallel. Recommendation for
    now: S4's integration project runs files one at a time (`fileParallelism: false`, an S4
    step 12 setting); add a per-file database cloned from a template only when the suite gets
    slow. OK?

Q9. **Review zone.** `create-login.ts` defines what "least privilege" means in every RLS test.
    Add `/packages/testkit/src/postgres/` to CODEOWNERS and CLAUDE.md's review zones?
    Recommendation: yes; it is small and rarely changes.

Q10. **Branch and PR.** Build testkit on `feat/s4-sign-in` inside the foundation PR (simplest),
     or on its own branch and PR merged first (smaller review)? Recommendation: own branch
     `chore/testkit-postgres` and PR, then rebase `feat/s4-sign-in`, because it touches four
     review-zone files unrelated to S4.

Q11. **Defaults.** `startupTimeoutMs` 120 s (allows the first image pull), allowed 10 s–600 s;
     `commandMigration` `timeoutMs` 120 s, allowed 1 s–600 s. OK?

Q12. **Port binding.** Docker publishes mapped ports on all host interfaces by default, unlike
     Compose here (`127.0.0.1` only). Step 4 checks whether Testcontainers 12 can bind the mapped
     port to `127.0.0.1` (this spec does not assume it can). If it can, use it. If not, random
     passwords are the defence, and the developer's firewall the second one. Acceptable?

Q13. **URLs as strings or `Secret`.** Strings (recommended), because Vitest `provide()` carries
     only plain data and `Secret` is a class, so tests would unwrap and rewrap anyway. Or return
     `Secret` from `startPostgres` and have the global setup unwrap it before `provide()`?

Q14. **Reaper image.** Testcontainers pulls its Ryuk reaper image by tag, not digest. Pin it by
     digest through Testcontainers' environment setting for the reaper image (to be confirmed in
     step 4), in the test scripts and CI? Recommendation: yes, in the same commit as the CI job;
     never disable the reaper.

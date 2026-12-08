import { Module } from "@nestjs/common";
import {
  AccountFixtureController,
  AuthenticatedFixtureController,
  ClientInfoFixtureController,
  FailureFixtureController,
  PublicFixtureController,
  SlowFixtureController,
  WorkspaceFixtureController,
} from "./fixtures.controllers.ts";

/** Test-only routes that exercise the global guard, pipe, filter and hooks. */
@Module({
  controllers: [
    PublicFixtureController,
    AuthenticatedFixtureController,
    ClientInfoFixtureController,
    AccountFixtureController,
    WorkspaceFixtureController,
    FailureFixtureController,
    SlowFixtureController,
  ],
})
export class FixturesModule {}

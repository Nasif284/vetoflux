import { Module } from "@nestjs/common";
import {
  AccountFixtureController,
  AuthenticatedFixtureController,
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
    AccountFixtureController,
    WorkspaceFixtureController,
    FailureFixtureController,
    SlowFixtureController,
  ],
})
export class FixturesModule {}

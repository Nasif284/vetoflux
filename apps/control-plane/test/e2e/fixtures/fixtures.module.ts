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

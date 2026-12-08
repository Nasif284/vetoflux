import { Body, Controller, Get, Module, Post, Query } from "@nestjs/common";
import { Public } from "../../../src/shared/interface/http/decorators/public.decorator.ts";
import { RequireWorkspaceAction } from "../../../src/shared/interface/http/decorators/require-workspace-action.decorator.ts";
import { FIXTURE_ACTION } from "./fixtures.controllers.ts";

@Controller("workspaces/:ws/orphans")
class WorkspaceRouteWithoutActionController {
  @Get()
  list(): { orphans: string[] } {
    return { orphans: [] };
  }
}

@Controller("workspaces/:ws/mystery")
class UnknownActionController {
  @Get()
  @RequireWorkspaceAction("mystery.destroy-everything")
  list(): { mystery: string[] } {
    return { mystery: [] };
  }
}

@Controller("workspaces/:ws/exposed")
class PublicWorkspaceController {
  @Get()
  @Public()
  @RequireWorkspaceAction(FIXTURE_ACTION)
  list(): { exposed: string[] } {
    return { exposed: [] };
  }
}

/** A `{ws}` route with no @RequireWorkspaceAction. */
@Module({ controllers: [WorkspaceRouteWithoutActionController] })
export class WorkspaceRouteWithoutActionModule {}

/** A `{ws}` route whose action the authorizer does not know. */
@Module({ controllers: [UnknownActionController] })
export class UnknownActionModule {}

/** A route that is both @Public and workspace-scoped. */
@Module({ controllers: [PublicWorkspaceController] })
export class PublicWorkspaceModule {}

@Public()
@Controller("unvalidated")
class UnvalidatedInputController {
  @Post("body")
  body(@Body() body: unknown): unknown {
    return body;
  }

  @Get("query")
  query(@Query() query: unknown): unknown {
    return query;
  }
}

/** Reads the body and the query with plain @Body()/@Query(), so nothing validates them. */
@Module({ controllers: [UnvalidatedInputController] })
export class UnvalidatedInputModule {}

/** A provider whose factory throws during startup; the message holds a token-like value. */
@Module({
  providers: [
    {
      provide: "FAILING_PROVIDER",
      useFactory: (): never => {
        throw new Error("factory failed token=sk-live-123");
      },
    },
  ],
})
export class FailingProviderModule {}

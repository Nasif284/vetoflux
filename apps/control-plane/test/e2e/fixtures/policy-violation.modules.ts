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

@Module({ controllers: [WorkspaceRouteWithoutActionController] })
export class WorkspaceRouteWithoutActionModule {}

@Module({ controllers: [UnknownActionController] })
export class UnknownActionModule {}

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

@Module({ controllers: [UnvalidatedInputController] })
export class UnvalidatedInputModule {}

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

import { Controller, Get, type INestApplication, type Type } from "@nestjs/common";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { afterEach, describe, expect, it } from "vitest";
import { FakeWorkspaceAuthorizer } from "../../../../../test/fakes/shared/services/fake-workspace-authorizer.ts";
import { AllowUnverified } from "../decorators/allow-unverified.decorator.ts";
import { Public } from "../decorators/public.decorator.ts";
import { RequireWorkspaceAction } from "../decorators/require-workspace-action.decorator.ts";
import { DenyAllWorkspaceAuthorizer } from "./deny-all.authenticators.ts";
import { checkRoutePolicy } from "./route-policy.check.ts";
import { WORKSPACE_AUTHORIZER, type WorkspaceAuthorizer } from "./workspace-access.guard.ts";

@Controller("workspaces/:ws/agents")
class ValidWorkspaceController {
  @RequireWorkspaceAction("read")
  @Get()
  list(): void {}
}

@Controller("open")
class PublicPlainController {
  @Public()
  @Get()
  index(): void {}
}

@Controller("me")
class AuthenticatedPlainController {
  @Get()
  me(): void {}
}

@RequireWorkspaceAction("read")
@Controller("workspaces/:ws/members")
class ClassActionController {
  @Get()
  list(): void {}

  @Get("roles")
  roles(): void {}
}

@Controller("workspaces/:ws/missing")
class MissingActionController {
  @Get()
  list(): void {}
}

@Controller("workspaces/:ws/unknown")
class UnknownActionController {
  @RequireWorkspaceAction("delete_everything")
  @Get()
  list(): void {}
}

@Controller("workspaces/:ws/public-method")
class PublicMethodController {
  @Public()
  @RequireWorkspaceAction("read")
  @Get()
  list(): void {}
}

@Public()
@Controller("workspaces/:ws/public-class")
class PublicClassController {
  @RequireWorkspaceAction("read")
  @Get()
  list(): void {}
}

@Controller("no-ws")
class ActionWithoutWsController {
  @RequireWorkspaceAction("read")
  @Get()
  list(): void {}
}

@Controller("workspaces")
class MethodPathWsController {
  @Get(":ws/agents")
  list(): void {}
}

@Controller("workspaces/:ws/first")
class FirstOffenderController {
  @Get()
  list(): void {}
}

@Controller("workspaces/:ws/second")
class SecondOffenderController {
  @RequireWorkspaceAction("delete_everything")
  @Get()
  list(): void {}
}

@Controller("workspaces/:workspaceId/agents")
class RenamedWorkspaceParameterController {
  @Get()
  list(): void {}
}

@Controller("projects/:workspace_id/agents")
class WorkspaceLikeParameterController {
  @Get()
  list(): void {}
}

@Controller("workspaces/:ws?")
class OptionalWorkspaceController {
  @RequireWorkspaceAction("read")
  @Get()
  list(): void {}
}

@Controller("both-method")
class PublicAndAllowUnverifiedMethodController {
  @Public()
  @AllowUnverified()
  @Get()
  index(): void {}
}

@Public()
@Controller("both-class-method")
class PublicClassAllowUnverifiedMethodController {
  @AllowUnverified()
  @Get()
  index(): void {}
}

@AllowUnverified()
@Controller("both-class-public-method")
class AllowUnverifiedClassPublicMethodController {
  @Public()
  @Get()
  index(): void {}
}

@Controller("workspaces/:ws/allow-method")
class AllowUnverifiedWorkspaceMethodController {
  @AllowUnverified()
  @RequireWorkspaceAction("read")
  @Get()
  list(): void {}
}

@AllowUnverified()
@Controller("workspaces/:ws/allow-class")
class AllowUnverifiedClassWorkspaceMethodController {
  @RequireWorkspaceAction("read")
  @Get()
  list(): void {}
}

@RequireWorkspaceAction("read")
@Controller("workspaces/:ws/action-class")
class ActionClassAllowUnverifiedMethodController {
  @AllowUnverified()
  @Get()
  list(): void {}
}

@Controller("allow-only")
class AllowUnverifiedOnlyController {
  @AllowUnverified()
  @Get()
  index(): void {}
}

let app: INestApplication | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function build(
  controllers: Type[],
  authorizer: WorkspaceAuthorizer = new FakeWorkspaceAuthorizer(["read", "manage_agents"], []),
): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({
    controllers,
    providers: [{ provide: WORKSPACE_AUTHORIZER, useValue: authorizer }],
  }).compile();
  const created = moduleRef.createNestApplication(new FastifyAdapter());
  created.useLogger(false);
  await created.init();
  app = created;
  return created;
}

describe("checkRoutePolicy", () => {
  it("refuses a :ws route without an action and names it", async () => {
    const nest = await build([MissingActionController]);

    expect(() => {
      checkRoutePolicy(nest);
    }).toThrow(/workspaces\/:ws\/missing/);
    expect(() => {
      checkRoutePolicy(nest);
    }).toThrow(/RequireWorkspaceAction|action/);
  });

  it("refuses an unknown action name", async () => {
    const nest = await build([UnknownActionController]);

    expect(() => {
      checkRoutePolicy(nest);
    }).toThrow(/delete_everything/);
  });

  it("refuses a @Public method on a :ws route", async () => {
    const nest = await build([PublicMethodController]);

    expect(() => {
      checkRoutePolicy(nest);
    }).toThrow(/workspaces\/:ws\/public-method/);
  });

  it("refuses a @Public class whose path has :ws", async () => {
    const nest = await build([PublicClassController]);

    expect(() => {
      checkRoutePolicy(nest);
    }).toThrow(/workspaces\/:ws\/public-class/);
  });

  it("refuses @RequireWorkspaceAction on a route without :ws", async () => {
    const nest = await build([ActionWithoutWsController]);

    expect(() => {
      checkRoutePolicy(nest);
    }).toThrow(/no-ws/);
  });

  it("refuses :ws that is only in the method path and has no action", async () => {
    const nest = await build([MethodPathWsController]);

    expect(() => {
      checkRoutePolicy(nest);
    }).toThrow(/:ws\/agents/);
  });

  it("lists every offending route when there are two", async () => {
    const nest = await build([FirstOffenderController, SecondOffenderController]);

    expect(() => {
      checkRoutePolicy(nest);
    }).toThrow(/workspaces\/:ws\/first[\s\S]*workspaces\/:ws\/second/);
  });

  it("names the HTTP method of an offending route", async () => {
    const nest = await build([MissingActionController]);

    expect(() => {
      checkRoutePolicy(nest);
    }).toThrow(/GET/i);
  });

  it("accepts valid workspace, public and ordinary authenticated routes", async () => {
    const nest = await build([
      ValidWorkspaceController,
      PublicPlainController,
      AuthenticatedPlainController,
    ]);

    expect(() => {
      checkRoutePolicy(nest);
    }).not.toThrow();
  });

  it("accepts a class-level action covering every method of a :ws controller", async () => {
    const nest = await build([ClassActionController]);

    expect(() => {
      checkRoutePolicy(nest);
    }).not.toThrow();
  });

  it("with the deny-all authorizer an app that has a workspace route is refused", async () => {
    const nest = await build([ValidWorkspaceController], new DenyAllWorkspaceAuthorizer());

    expect(() => {
      checkRoutePolicy(nest);
    }).toThrow(/read/);
  });
  it("refuses a workspaces/ segment whose parameter is not named :ws", async () => {
    const nest = await build([RenamedWorkspaceParameterController]);

    expect(() => {
      checkRoutePolicy(nest);
    }).toThrow(/workspaces\/:workspaceId\/agents.*:ws/);
  });

  it("refuses a workspace-like parameter name other than :ws", async () => {
    const nest = await build([WorkspaceLikeParameterController]);

    expect(() => {
      checkRoutePolicy(nest);
    }).toThrow(/:workspace_id/);
  });

  it("refuses an optional :ws?, which would let the route run without a workspace", async () => {
    const nest = await build([OptionalWorkspaceController]);

    expect(() => {
      checkRoutePolicy(nest);
    }).toThrow(/optional/);
  });

  it.each([
    ["on the method", PublicAndAllowUnverifiedMethodController, /both-method/],
    ["on the class and method", PublicClassAllowUnverifiedMethodController, /both-class-method/],
    [
      "on the method and class (reversed)",
      AllowUnverifiedClassPublicMethodController,
      /both-class-public-method/,
    ],
  ])(
    "refuses a route marked both @Public and @AllowUnverified (%s)",
    async (_name, controller, route) => {
      const nest = await build([controller]);

      expect(() => {
        checkRoutePolicy(nest);
      }).toThrow(route);
      expect(() => {
        checkRoutePolicy(nest);
      }).toThrow(/Public[\s\S]*AllowUnverified|AllowUnverified[\s\S]*Public/);
    },
  );

  it.each([
    ["on the method", AllowUnverifiedWorkspaceMethodController, /workspaces\/:ws\/allow-method/],
    [
      "@AllowUnverified on the class",
      AllowUnverifiedClassWorkspaceMethodController,
      /workspaces\/:ws\/allow-class/,
    ],
    [
      "@RequireWorkspaceAction on the class",
      ActionClassAllowUnverifiedMethodController,
      /workspaces\/:ws\/action-class/,
    ],
  ])(
    "refuses a route marked both @AllowUnverified and @RequireWorkspaceAction (%s)",
    async (_name, controller, route) => {
      const nest = await build([controller]);

      expect(() => {
        checkRoutePolicy(nest);
      }).toThrow(route);
      expect(() => {
        checkRoutePolicy(nest);
      }).toThrow(
        /AllowUnverified[\s\S]*RequireWorkspaceAction|RequireWorkspaceAction[\s\S]*AllowUnverified/,
      );
    },
  );

  it("accepts @AllowUnverified alone on an authenticated route", async () => {
    const nest = await build([AllowUnverifiedOnlyController]);

    expect(() => {
      checkRoutePolicy(nest);
    }).not.toThrow();
  });
});

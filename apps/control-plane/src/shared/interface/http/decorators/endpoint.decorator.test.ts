import "reflect-metadata";
import { HttpStatus } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import { ErrorCodes } from "@vetoflux/errors";
import { Access, Endpoint } from "./endpoint.decorator.ts";
import { IS_PUBLIC_KEY } from "./public.decorator.ts";
import { RESPONSE_ENVELOPE_KEY } from "../interceptors/response-envelope.interceptor.ts";
import { WORKSPACE_ACTION_KEY } from "./require-workspace-action.decorator.ts";

// Nest's own metadata keys (@nestjs/common/constants and @nestjs/swagger/dist/constants).
const HTTP_CODE_KEY = "__httpCode__";
const SWAGGER_RESPONSES_KEY = "swagger/apiResponse";
const SWAGGER_SECURITY_KEY = "swagger/apiSecurity";
const SWAGGER_PARAMETERS_KEY = "swagger/apiParameters";

class ResponseDoc {
  id!: string;
}

class Fixture {
  @Endpoint({ access: Access.PUBLIC, status: HttpStatus.OK, raw: true, response: ResponseDoc })
  publicRoute(): void {}

  @Endpoint({ access: Access.COOKIE, status: HttpStatus.OK, message: "Signed out." })
  cookieRoute(): void {}

  @Endpoint({
    access: Access.USER,
    status: HttpStatus.CREATED,
    message: "Created.",
    response: ResponseDoc,
  })
  userRoute(): void {}

  @Endpoint({
    access: Access.workspace("manage_members"),
    status: HttpStatus.OK,
    message: "Listed.",
    response: ResponseDoc,
    list: true,
    errors: [ErrorCodes.VALIDATION_FAILED],
  })
  workspaceRoute(): void {}
}

function metadata(key: string, method: keyof Fixture): unknown {
  const handler: unknown = Object.getOwnPropertyDescriptor(Fixture.prototype, method)?.value;
  if (typeof handler !== "function") {
    throw new Error(`no handler named ${method}`);
  }
  return Reflect.getMetadata(key, handler);
}

function documentedStatuses(method: keyof Fixture): string[] {
  const responses = metadata(SWAGGER_RESPONSES_KEY, method) as Record<string, unknown>;
  return Object.keys(responses).sort();
}

describe("@Endpoint", () => {
  it("sets the success status code", () => {
    expect(metadata(HTTP_CODE_KEY, "userRoute")).toBe(HttpStatus.CREATED);
    expect(metadata(HTTP_CODE_KEY, "cookieRoute")).toBe(HttpStatus.OK);
  });

  it("records the envelope's status, message and list flag for the interceptor", () => {
    expect(metadata(RESPONSE_ENVELOPE_KEY, "userRoute")).toStrictEqual({
      statusCode: HttpStatus.CREATED,
      message: "Created.",
      list: false,
    });
    expect(metadata(RESPONSE_ENVELOPE_KEY, "workspaceRoute")).toStrictEqual({
      statusCode: HttpStatus.OK,
      message: "Listed.",
      list: true,
    });
  });

  it("records no envelope for a raw route", () => {
    expect(metadata(RESPONSE_ENVELOPE_KEY, "publicRoute")).toBeUndefined();
  });

  it("documents the envelope, not the bare response, as the success body", () => {
    const responses = metadata(SWAGGER_RESPONSES_KEY, "userRoute") as Record<
      string,
      { type?: { name: string } }
    >;
    const listResponses = metadata(SWAGGER_RESPONSES_KEY, "workspaceRoute") as Record<
      string,
      { type?: { name: string } }
    >;
    const cookieResponses = metadata(SWAGGER_RESPONSES_KEY, "cookieRoute") as Record<
      string,
      { type?: { name: string } }
    >;

    expect(responses["201"]?.type?.name).toBe("ResponseEnvelope");
    expect(listResponses["200"]?.type?.name).toBe("ResponsePage");
    expect(cookieResponses["200"]?.type?.name).toBe("MessageResponseDoc");
  });

  it("marks only PUBLIC and COOKIE routes as public", () => {
    expect(metadata(IS_PUBLIC_KEY, "publicRoute")).toBe(true);
    expect(metadata(IS_PUBLIC_KEY, "cookieRoute")).toBe(true);
    expect(metadata(IS_PUBLIC_KEY, "userRoute")).toBeUndefined();
    expect(metadata(IS_PUBLIC_KEY, "workspaceRoute")).toBeUndefined();
  });

  it("names the workspace action only on workspace routes", () => {
    expect(metadata(WORKSPACE_ACTION_KEY, "workspaceRoute")).toBe("manage_members");
    expect(metadata(WORKSPACE_ACTION_KEY, "userRoute")).toBeUndefined();
    expect(metadata(WORKSPACE_ACTION_KEY, "publicRoute")).toBeUndefined();
  });

  it("documents bearer auth for USER and workspace routes, cookie auth for COOKIE routes", () => {
    expect(metadata(SWAGGER_SECURITY_KEY, "userRoute")).toStrictEqual([{ bearer: [] }]);
    expect(metadata(SWAGGER_SECURITY_KEY, "workspaceRoute")).toStrictEqual([{ bearer: [] }]);
    expect(metadata(SWAGGER_SECURITY_KEY, "cookieRoute")).toStrictEqual([{ cookie: [] }]);
    expect(metadata(SWAGGER_SECURITY_KEY, "publicRoute")).toBeUndefined();
  });

  it("documents the :ws parameter on workspace routes", () => {
    const parameters = metadata(SWAGGER_PARAMETERS_KEY, "workspaceRoute") as { name: string }[];
    expect(parameters.map((parameter) => parameter.name)).toContain("ws");
  });

  it("adds the access level's errors to the route's own, plus VF_INTERNAL", () => {
    expect(documentedStatuses("publicRoute")).toStrictEqual(["200", "500"]);
    expect(documentedStatuses("userRoute")).toStrictEqual(["201", "401", "500"]);
    expect(documentedStatuses("workspaceRoute")).toStrictEqual([
      "200",
      "400",
      "401",
      "403",
      "404",
      "500",
    ]);
  });
});

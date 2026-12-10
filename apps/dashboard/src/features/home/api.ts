import type { HttpClient } from "../../shared/api-client/http-client.ts";
import type { components } from "../../shared/api-client/schema.gen.ts";
import type { MeSummary } from "./model.ts";

type MeResponse = components["schemas"]["MeResponse"];

export function toMeSummary(response: MeResponse): MeSummary {
  return {
    user: {
      id: response.user.id,
      email: response.user.email,
      displayName: response.user.display_name,
    },
    workspaces: response.workspaces.map((workspace) => ({
      id: workspace.id,
      slug: workspace.slug,
      name: workspace.name,
      role: workspace.role,
    })),
  };
}

export async function fetchMe(httpClient: HttpClient): Promise<MeSummary> {
  const response = await httpClient.request<MeResponse>("/api/v1/me");
  return toMeSummary(response);
}

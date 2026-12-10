import type { HttpClient } from "../../../shared/api-client/http-client.ts";
import type { MeResponse, MeSummary } from "../interfaces/home.interfaces.ts";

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

export function createHomeService(http: HttpClient) {
  return {
    async fetchMe(signal?: AbortSignal): Promise<MeSummary> {
      const response = await http.request<MeResponse>("/api/v1/me", { signal });
      return toMeSummary(response);
    },
  };
}

export type HomeService = ReturnType<typeof createHomeService>;

import { useQueryClient } from "@tanstack/react-query";
import { useLocation, useNavigate } from "react-router";
import { CreateWorkspaceForm } from "../components/create-workspace-form.tsx";
import { OnboardingLayout } from "../components/onboarding-layout.tsx";
import { useMe } from "../hooks/use-me.ts";
import { parseFromSearch } from "../validators/from-search.schema.ts";
import { workspaceSlugSchema } from "../validators/workspace-slug.schema.ts";

export interface CreateWorkspacePageProps {
  readonly buildInviteTeamPath: (slug: string) => string;
  readonly buildMembersPath: (slug: string) => string;
}

export function CreateWorkspacePage({
  buildInviteTeamPath,
  buildMembersPath,
}: CreateWorkspacePageProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const meQuery = useMe();

  const workspaces = meQuery.data?.workspaces ?? [];
  const fromSlug = parseFromSearch(location.search);
  const validFromSlug =
    fromSlug !== undefined && workspaceSlugSchema.safeParse(fromSlug).success
      ? workspaces.find((ws) => ws.slug === fromSlug)?.slug
      : undefined;
  const cancelSlug = validFromSlug ?? workspaces[0]?.slug;

  return (
    <OnboardingLayout step={1}>
      <CreateWorkspaceForm
        onCreated={(workspace) => {
          queryClient.removeQueries({
            predicate: (query) => query.queryKey[0] === "w" && query.queryKey[1] !== workspace.id,
          });
          void navigate(buildInviteTeamPath(workspace.slug));
        }}
        onCancel={
          cancelSlug !== undefined
            ? () => {
                void navigate(buildMembersPath(cancelSlug));
              }
            : undefined
        }
      />
    </OnboardingLayout>
  );
}

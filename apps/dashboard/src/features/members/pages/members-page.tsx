import { useSearchParams } from "react-router";
import { Banner } from "../../../shared/ui/banner.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { Spinner } from "../../../shared/ui/spinner.tsx";
import { useSession } from "../../auth/index.ts";
import { useCurrentWorkspace } from "../../workspaces/index.ts";
import { MembersTable } from "../components/members-table.tsx";
import { useMembers } from "../hooks/use-members.ts";
import { mapMembersLoadError } from "../messages/members.messages.ts";
import { parseListPage } from "../validators/list-page.schema.ts";

export function MembersPage() {
  const workspace = useCurrentWorkspace();
  const { state } = useSession();
  const [searchParams, setSearchParams] = useSearchParams();
  const page = parseListPage(searchParams.get("page"));
  const membersQuery = useMembers(workspace.workspaceId, page);
  const currentUserId = state.status === "authenticated" ? state.session.user.id : null;

  function handlePageChange(nextPage: number): void {
    const nextParams = new URLSearchParams(searchParams);
    if (nextPage <= 1) {
      nextParams.delete("page");
    } else {
      nextParams.set("page", String(nextPage));
    }
    setSearchParams(nextParams);
  }

  return (
    <div className="flex flex-col gap-24">
      <div className="flex flex-col gap-4">
        <h1 className="text-heading-1 text-text-primary">Members</h1>
        <p className="text-body text-text-secondary">
          {workspace.name} workspace · changes apply to everyone in it
        </p>
      </div>

      {membersQuery.isPending ? (
        <div className="flex items-center gap-8 py-16 text-body text-text-secondary">
          <Spinner size="md" />
          <span>Loading members…</span>
        </div>
      ) : membersQuery.isError ? (
        (() => {
          const loadError = mapMembersLoadError(membersQuery.error);
          return (
            <Banner
              tone={loadError.tone}
              title={loadError.title}
              message={loadError.message}
              action={
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    void membersQuery.refetch();
                  }}
                >
                  Retry
                </Button>
              }
            />
          );
        })()
      ) : (
        <MembersTable
          data={membersQuery.data}
          currentUserId={currentUserId}
          onPageChange={handlePageChange}
        />
      )}
    </div>
  );
}

import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { type IDisplayError, defaultErrorCopy } from "../../../shared/errors/error-copy.ts";
import { Banner } from "../../../shared/ui/banner.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { EmptyState } from "../../../shared/ui/empty-state.tsx";
import { IconChevronLeft } from "../../../shared/ui/icons/chevron-left.tsx";
import { IconPolicies } from "../../../shared/ui/icons/policies.tsx";
import { SkeletonRows } from "../../../shared/ui/skeleton-rows.tsx";
import { Table, TableBody } from "../../../shared/ui/table.tsx";
import { parseListPage } from "../../../shared/validators/list-page.schema.ts";
import { useMemberNames } from "../../members/index.ts";
import { PageLinks } from "../../tools/index.ts";
import { canManagePolicies, useCurrentWorkspace, WorkspacePage } from "../../workspaces/index.ts";
import { CompareCard } from "../components/compare-card.tsx";
import { VersionsTable, VersionsTableHead } from "../components/versions-table.tsx";
import { useActivePolicy } from "../hooks/use-active-policy.ts";
import { useCreateDraft } from "../hooks/use-create-draft.ts";
import { useDraft } from "../hooks/use-draft.ts";
import { usePolicyVersions } from "../hooks/use-policy-versions.ts";
import { isDraftExistsError, mapStartDraftError } from "../messages/policies.messages.ts";
import { resolveCompareSelection } from "../validators/compare-search.schema.ts";

export interface IPolicyVersionsPageProps {
  readonly buildPoliciesPath: (slug: string) => string;
  readonly buildDraftPath: (slug: string) => string;
}

export function PolicyVersionsPage({
  buildPoliciesPath,
  buildDraftPath,
}: IPolicyVersionsPageProps) {
  const { workspaceId, slug, myRole } = useCurrentWorkspace();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const canManage = canManagePolicies(myRole);

  const versionsQuery = usePolicyVersions(workspaceId, parseListPage(searchParams.get("page")));
  const activeQuery = useActivePolicy(workspaceId);
  const draftQuery = useDraft(workspaceId);
  const membersQuery = useMemberNames(workspaceId);
  const createDraft = useCreateDraft(workspaceId);
  const [startError, setStartError] = useState<IDisplayError | null>(null);

  const versions = versionsQuery.data?.items ?? [];
  const activeVersionNo = activeQuery.data?.versionNo ?? null;
  const hasDraft = draftQuery.isSuccess;
  const compareSelection = resolveCompareSelection(searchParams, versions, activeVersionNo);

  function handleStartDraftFrom(versionNo: number): void {
    setStartError(null);
    createDraft.mutate(versionNo, {
      onSuccess: () => {
        void navigate(buildDraftPath(slug));
      },
      onError: (error) => {
        if (isDraftExistsError(error)) {
          void draftQuery.refetch();
          void navigate(buildDraftPath(slug));
          return;
        }
        setStartError(mapStartDraftError(error));
      },
    });
  }

  function updateCompareParams(nextFrom: number, nextTo: number): void {
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set("from", String(nextFrom));
    nextParams.set("to", String(nextTo));
    setSearchParams(nextParams, { replace: true });
  }

  function renderContent() {
    if (versionsQuery.isPending) {
      return (
        <Table>
          <VersionsTableHead />
          <TableBody>
            <SkeletonRows rows={4} columns={5} />
          </TableBody>
        </Table>
      );
    }

    if (versionsQuery.isError) {
      const errorCopy = defaultErrorCopy(versionsQuery.error);
      return (
        <Banner
          tone={errorCopy.tone}
          title={errorCopy.title}
          message={errorCopy.message}
          action={
            <Button
              variant="ghost"
              size="sm"
              className="-mt-6 -mr-8"
              onClick={() => {
                void versionsQuery.refetch();
              }}
            >
              Retry
            </Button>
          }
        />
      );
    }

    const { meta } = versionsQuery.data;
    if (meta.totalItems === 0) {
      return (
        <EmptyState
          icon={<IconPolicies size={20} />}
          title="No versions yet"
          message="The first version appears here when someone starts a draft."
        />
      );
    }

    return (
      <>
        <VersionsTable
          versions={versions}
          activeVersionNo={activeVersionNo}
          hasDraft={hasDraft}
          canManage={canManage}
          isStartingDraft={createDraft.isPending}
          memberNames={membersQuery.data}
          onOpenDraft={() => {
            void navigate(buildDraftPath(slug));
          }}
          onStartDraftFrom={handleStartDraftFrom}
        />
        <PageLinks
          meta={meta}
          onPageChange={(page) => {
            // The compared versions are chosen from the page that is shown.
            setSearchParams(page > 1 ? { page: String(page) } : {});
          }}
        />
        {compareSelection !== null ? (
          <CompareCard
            workspaceId={workspaceId}
            versions={versions}
            fromVersionNo={compareSelection.fromVersionNo}
            toVersionNo={compareSelection.toVersionNo}
            onChangeFrom={(nextFrom) => {
              updateCompareParams(nextFrom, compareSelection.toVersionNo);
            }}
            onChangeTo={(nextTo) => {
              updateCompareParams(compareSelection.fromVersionNo, nextTo);
            }}
          />
        ) : (
          <p className="text-small text-text-tertiary">There is nothing to compare yet.</p>
        )}
      </>
    );
  }

  return (
    <WorkspacePage breadcrumb={{ section: "Policies", current: "Versions" }}>
      <Link
        to={buildPoliciesPath(slug)}
        className="inline-flex items-center gap-6 self-start text-small-medium text-text-secondary hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action-primary"
      >
        <IconChevronLeft size={16} />
        <span>Policy</span>
      </Link>

      <div className="flex flex-col gap-6">
        <h1 className="text-heading-1 text-text-primary">Policy versions</h1>
        <p className="text-body text-text-secondary">
          Every version of this policy. A published version never changes.
        </p>
      </div>

      {startError !== null ? (
        <Banner tone={startError.tone} title={startError.title} message={startError.message} />
      ) : null}

      {renderContent()}
    </WorkspacePage>
  );
}

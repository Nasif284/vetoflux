import { classifyError } from "../../../shared/errors/error-kind.ts";
import { defaultErrorCopy } from "../../../shared/errors/error-copy.ts";
import { formatDate, formatTime } from "../../../shared/lib/format-date.ts";
import { Badge } from "../../../shared/ui/badge.tsx";
import { Banner } from "../../../shared/ui/banner.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { IconInfo } from "../../../shared/ui/icons/info.tsx";
import { useMemberNames } from "../../members/index.ts";
import { toVisibleString } from "../../tools/index.ts";
import { canManagePolicies, useCurrentWorkspace, WorkspacePage } from "../../workspaces/index.ts";
import { PolicyEmpty } from "../components/policy-empty.tsx";
import { PolicyHowRulesCombine } from "../components/policy-how-rules-combine.tsx";
import { PolicyLoading } from "../components/policy-loading.tsx";
import { PolicyRulesTable } from "../components/policy-rules-table.tsx";
import { useActivePolicy } from "../hooks/use-active-policy.ts";
import type { IPolicyVersion } from "../interfaces/policies.interfaces.ts";

function isNotFoundError(error: unknown): boolean {
  const classified = classifyError(error);
  return classified.kind === "api" && classified.error.status === 404;
}

function formatPublishedSubtitle(
  policy: IPolicyVersion,
  memberNames: ReadonlyMap<string, string> | undefined,
): string {
  const publishedAt = policy.publishedAt ?? policy.updatedAt;
  const datePart = formatDate(publishedAt);
  const timePart = formatTime(new Date(publishedAt));
  const when = datePart !== "" ? `${datePart}, ${timePart}` : timePart;
  const publisherName =
    policy.publishedBy !== null ? memberNames?.get(policy.publishedBy) : undefined;
  const who =
    publisherName !== undefined ? `Published by ${publisherName} on ${when}` : `Published on ${when}`;
  const note =
    policy.changeNote !== null && policy.changeNote !== ""
      ? ` · “${toVisibleString(policy.changeNote)}”`
      : "";
  return `${who}${note}`;
}

export function PolicyPage() {
  const { workspaceId, myRole } = useCurrentWorkspace();
  const canManage = canManagePolicies(myRole);
  const activeQuery = useActivePolicy(workspaceId);
  const membersQuery = useMemberNames(workspaceId);

  const policy = activeQuery.data;
  const isEmpty = activeQuery.isError && isNotFoundError(activeQuery.error);
  const isLoadError = activeQuery.isError && !isEmpty;

  function renderBody() {
    if (activeQuery.isPending) {
      return <PolicyLoading />;
    }
    if (isEmpty) {
      return <PolicyEmpty canManage={canManage} />;
    }
    if (isLoadError) {
      const errorCopy = defaultErrorCopy(activeQuery.error);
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
                void activeQuery.refetch();
              }}
            >
              Retry
            </Button>
          }
        />
      );
    }
    if (policy === undefined) {
      return null;
    }
    return (
      <>
        <PolicyHowRulesCombine />
        <PolicyRulesTable rules={policy.rules} />
        <div className="flex w-full items-start gap-8 text-text-tertiary">
          <IconInfo size={16} className="mt-2 shrink-0" />
          <p className="min-w-0 flex-1 text-small">
            This is the published policy. Published versions never change; to edit, start a draft.
            Rules apply to every agent unless their condition names one (agent.name == “…”).
          </p>
        </div>
      </>
    );
  }

  return (
    <WorkspacePage breadcrumb={{ section: "Configure", current: "Policies" }}>
      <div className="flex w-full items-end gap-16">
        <div className="flex min-w-0 flex-1 flex-col gap-6">
          <div className="flex items-center gap-8">
            <h1 className="text-heading-1 text-text-primary">Policy</h1>
            {policy !== undefined ? (
              <Badge tone="approved" label={`Active v${String(policy.versionNo)}`} />
            ) : null}
          </div>
          {policy !== undefined ? (
            <p className="text-body text-text-secondary">
              {formatPublishedSubtitle(policy, membersQuery.data)}
            </p>
          ) : null}
        </div>
        {policy !== undefined || isEmpty ? (
          <div className="flex shrink-0 items-center gap-8">
            <Button variant="secondary">Versions</Button>
            {policy !== undefined && canManage ? (
              <Button variant="primary">Start draft</Button>
            ) : null}
          </div>
        ) : null}
      </div>
      {renderBody()}
    </WorkspacePage>
  );
}

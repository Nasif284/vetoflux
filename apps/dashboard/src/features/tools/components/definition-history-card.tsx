import { useState } from "react";
import { Card } from "../../../shared/ui/card.tsx";
import { useToolVersions } from "../hooks/use-tool-versions.ts";
import { mapLoadError } from "../messages/tools.messages.ts";
import { ErrorBanner } from "./error-banner.tsx";
import { HistoryRow } from "./history-row.tsx";
import { PageLinks } from "./page-links.tsx";

export interface IDefinitionHistoryCardProps {
  readonly workspaceId: string;
  readonly toolId: string;
  readonly memberNames: ReadonlyMap<string, string> | undefined;
}

export function DefinitionHistoryCard({
  workspaceId,
  toolId,
  memberNames,
}: IDefinitionHistoryCardProps) {
  const [page, setPage] = useState(1);
  const versionsQuery = useToolVersions(workspaceId, toolId, page);

  return (
    <Card title="Definition history" description="Every distinct definition the server has served">
      {versionsQuery.isPending ? (
        <p role="status" className="text-small text-text-tertiary">
          Loading…
        </p>
      ) : null}
      {versionsQuery.isError ? (
        <ErrorBanner
          error={mapLoadError(versionsQuery.error, "Could not load the history")}
          onRetry={() => {
            void versionsQuery.refetch();
          }}
        />
      ) : null}
      {versionsQuery.isSuccess ? (
        <>
          <ol className="flex w-full flex-col gap-16">
            {versionsQuery.data.items.map((version) => (
              <HistoryRow key={version.id} version={version} memberNames={memberNames} />
            ))}
          </ol>
          <PageLinks meta={versionsQuery.data.meta} onPageChange={setPage} />
        </>
      ) : null}
    </Card>
  );
}

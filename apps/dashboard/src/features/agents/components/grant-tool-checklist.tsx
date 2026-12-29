import { useState } from "react";
import { Link } from "react-router";
import { Banner } from "../../../shared/ui/banner.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { SearchField } from "../../../shared/ui/search-field.tsx";
import type { IToolSummary } from "../../tools/index.ts";
import { MAX_GRANT_TOOLS } from "../constants/grant-limits.ts";
import { missingToolNames } from "../lib/missing-tool-names.ts";
import { GRANT_FIELD_COPY } from "../messages/grant-field.messages.ts";
import { GrantMissingTools } from "./grant-missing-tools.tsx";
import { GrantToolList } from "./grant-tool-list.tsx";
import { GrantToolsLoading } from "./grant-tools-loading.tsx";

export interface IGrantToolChecklistProps {
  /** Every tool of the upstream; undefined while they load. */
  readonly tools: readonly IToolSummary[] | undefined;
  readonly hasFailed: boolean;
  readonly onRetry: () => void;
  /** The names in the saved grant; empty for a new one. */
  readonly grantedNames: readonly string[];
  readonly tickedNames: readonly string[];
  readonly onChange: (names: string[]) => void;
  readonly error: string | undefined;
  readonly upstreamPath: string;
}

function countText(ticked: number, missing: number, listed: number, shown: number): string {
  const ofListed = `${String(ticked - missing)} of ${String(listed)}`;
  return missing === 0
    ? `${ofListed} ticked · showing ${String(shown)}.`
    : `${String(ticked)} ticked · ${ofListed} on the server · showing ${String(shown)}.`;
}

export function GrantToolChecklist({
  tools,
  hasFailed,
  onRetry,
  grantedNames,
  tickedNames,
  onChange,
  error,
  upstreamPath,
}: IGrantToolChecklistProps) {
  const [filter, setFilter] = useState("");

  function toggle(name: string, isTicked: boolean): void {
    const others = tickedNames.filter((ticked) => ticked !== name);
    onChange(isTicked ? [...others, name] : others);
  }

  if (hasFailed) {
    return (
      <Banner
        tone="blocked"
        title="Could not load every tool"
        message="You can't save until all of them are here."
        action={
          <div className="flex">
            <Button variant="ghost" size="sm" className="-mt-6 -mr-8" onClick={onRetry}>
              Try again
            </Button>
          </div>
        }
      />
    );
  }

  const search = <SearchField label="Filter tools" value={filter} onChange={setFilter} />;
  if (tools === undefined) {
    return (
      <>
        {search}
        <GrantToolsLoading />
      </>
    );
  }

  const missingNames = missingToolNames(tools, [...grantedNames, ...tickedNames]);
  const missingTicked = missingToolNames(tools, tickedNames).length;
  const wanted = filter.trim().toLowerCase();
  const shownTools = tools.filter(({ name }) => name.toLowerCase().includes(wanted));

  return (
    <>
      {tickedNames.length > MAX_GRANT_TOOLS ? (
        <Banner
          tone="blocked"
          title={GRANT_FIELD_COPY.tooManyTitle}
          message={GRANT_FIELD_COPY.tooManyMessage}
        />
      ) : null}
      {missingNames.length > 0 ? (
        <GrantMissingTools names={missingNames} tickedNames={tickedNames} onToggle={toggle} />
      ) : null}
      {tools.length === 0 ? (
        <Banner
          tone="neutral"
          title="Sync this upstream first"
          message="Vetoflux has not read its tools yet. Or choose All tools."
          action={
            <Link
              to={upstreamPath}
              className="-mt-6 -mr-8 flex h-control-sm items-center rounded-md px-8 text-small-medium text-text-primary transition-colors hover:bg-bg-raised"
            >
              Open upstream
            </Link>
          }
        />
      ) : (
        <>
          {search}
          <GrantToolList tools={shownTools} tickedNames={tickedNames} onToggle={toggle} />
          <p className="text-small text-text-tertiary">
            {countText(tickedNames.length, missingTicked, tools.length, shownTools.length)} Held
            tools can&apos;t be called until they are reviewed, even when ticked.
          </p>
          {error !== undefined && tickedNames.length <= MAX_GRANT_TOOLS ? (
            <p role="alert" className="text-small text-status-blocked">
              {error}
            </p>
          ) : null}
        </>
      )}
    </>
  );
}

import { useState } from "react";
import { formatShortDate } from "../../../shared/lib/format-date.ts";
import { Banner } from "../../../shared/ui/banner.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { Card } from "../../../shared/ui/card.tsx";
import type { IOpenParts } from "../hooks/use-open-parts.ts";
import type { IToolVersion } from "../interfaces/tools.interfaces.ts";
import type { IDefinitionChanges } from "../lib/definition-changes.ts";
import { type IDefinitionPart, partLabel } from "../lib/definition-parts.ts";
import { versionLabel } from "../lib/review-state.ts";
import { toVisibleName } from "../lib/visible-text.ts";
import { currentVersionHeading } from "../messages/review.messages.ts";
import { DefinitionDiff } from "./definition-diff.tsx";
import { DefinitionPartView } from "./definition-part-view.tsx";
import { HiddenCharactersBanner } from "./hidden-characters-banner.tsx";

export interface IChangesCardProps {
  readonly description: string;
  readonly approved: IToolVersion;
  readonly current: IToolVersion;
  readonly isReplaced: boolean;
  readonly changes: IDefinitionChanges;
  readonly currentParts: readonly IDefinitionPart[];
  readonly openParts: IOpenParts;
  /** Left out once the full definition is shown. */
  readonly onShowFull?: () => void;
}

function unchangedText(unchanged: readonly IDefinitionPart[]): string {
  const names = unchanged.map(({ field, label }) =>
    partLabel(field) === field ? toVisibleName(field) : label.toLowerCase(),
  );
  return `Not changed: ${names.join(", ")}.`;
}

export function ChangesCard({
  description,
  approved,
  current,
  isReplaced,
  changes,
  currentParts,
  openParts,
  onShowFull,
}: IChangesCardProps) {
  const [showsUnchanged, setShowsUnchanged] = useState(false);
  const approvedAt = approved.reviewedAt ?? approved.createdAt;

  return (
    <Card title="What changed" description={description}>
      <HiddenCharactersBanner parts={currentParts} />
      {changes.changed.map((change) => (
        <DefinitionDiff
          key={change.field}
          change={change}
          leftHeading={`${versionLabel(approved)} · approved ${formatShortDate(approvedAt)}`}
          rightHeading={currentVersionHeading(current, isReplaced)}
          isOpen={openParts.isOpen(change.field)}
          onOpen={() => {
            openParts.open(change.field);
          }}
        />
      ))}
      {changes.hasUnseenChange ? (
        <Banner
          tone="blocked"
          title="This definition changed in a way this page can’t show"
          message="Don’t approve it here."
        />
      ) : null}
      {changes.unchanged.length > 0 && !changes.hasUnseenChange ? (
        <div className="flex w-full flex-col items-start gap-16">
          <p className="w-full text-small wrap-anywhere text-text-tertiary">
            {unchangedText(changes.unchanged)}
          </p>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setShowsUnchanged(!showsUnchanged);
            }}
          >
            {showsUnchanged ? "Hide unchanged parts" : "Show unchanged parts"}
          </Button>
        </div>
      ) : null}
      {showsUnchanged && !changes.hasUnseenChange
        ? changes.unchanged.map((part) => (
            <DefinitionPartView
              key={part.field}
              part={part}
              isOpen={openParts.isOpen(part.field)}
              onOpen={() => {
                openParts.open(part.field);
              }}
            />
          ))
        : null}
      {changes.hasUnseenChange && onShowFull !== undefined ? (
        <div className="flex">
          <Button variant="ghost" size="sm" onClick={onShowFull}>
            Show the full definition
          </Button>
        </div>
      ) : null}
    </Card>
  );
}

import { Badge } from "../../../shared/ui/badge.tsx";

export interface IEditorHeaderProps {
  readonly versionNo: number;
  readonly basedOnVersionNo: number | null;
  readonly ruleCount: number;
  readonly validatedAt: string | null;
}

export function EditorHeader({
  versionNo,
  basedOnVersionNo,
  ruleCount,
  validatedAt,
}: IEditorHeaderProps) {
  const baseLabel = basedOnVersionNo !== null ? `Based on v${String(basedOnVersionNo)}` : "No base version";
  const countLabel = `${String(ruleCount)} ${ruleCount === 1 ? "rule" : "rules"}`;

  return (
    <div className="flex w-full items-end gap-12">
      <div className="flex min-w-0 flex-1 flex-col gap-6">
        <div className="flex items-center gap-8">
          <h1 className="text-heading-1 text-text-primary">{`Draft v${String(versionNo)}`}</h1>
          {validatedAt !== null ? (
            <Badge
              tone="approved"
              label="Valid · validate again to see the warnings"
              showDot={false}
            />
          ) : (
            <Badge tone="neutral" label="Not checked yet" showDot={false} />
          )}
        </div>
        <p className="text-body text-text-secondary">{`${baseLabel} · ${countLabel} · Saved`}</p>
      </div>
    </div>
  );
}

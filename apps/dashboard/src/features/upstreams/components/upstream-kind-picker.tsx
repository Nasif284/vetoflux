import { Card } from "../../../shared/ui/card.tsx";
import { Radio } from "../../../shared/ui/radio.tsx";
import { KIND_DESCRIPTIONS, KIND_LABELS, UpstreamKinds } from "../constants/upstream-kinds.ts";
import type { UpstreamKind } from "../interfaces/upstreams.interfaces.ts";

export interface IUpstreamKindPickerProps {
  readonly idPrefix: string;
  readonly kind: UpstreamKind;
  readonly onChange: (kind: UpstreamKind) => void;
}

export function UpstreamKindPicker({ idPrefix, kind, onChange }: IUpstreamKindPickerProps) {
  return (
    <Card title="1 · What are you connecting?">
      <div role="radiogroup" aria-label="What are you connecting?" className="flex gap-12">
        {Object.values(UpstreamKinds).map((value) => (
          <div
            key={value}
            className={`relative flex min-w-0 flex-1 flex-col gap-4 rounded-md border px-16 py-12 ${
              value === kind
                ? "border-border-strong bg-bg-subtle"
                : "border-border-default bg-bg-raised"
            }`}
          >
            <Radio
              id={`${idPrefix}-kind-${value}`}
              name={`${idPrefix}-kind`}
              value={value}
              label={KIND_LABELS[value]}
              checked={value === kind}
              className="after:absolute after:inset-0"
              onChange={() => {
                onChange(value);
              }}
            />
            <span className="text-small text-text-secondary">{KIND_DESCRIPTIONS[value]}</span>
          </div>
        ))}
      </div>
    </Card>
  );
}

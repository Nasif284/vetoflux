import { FLAT_KIND_DESCRIPTIONS, KIND_LABELS, UpstreamKinds } from "../constants/upstream-kinds.ts";
import type { IUpstreamKindPickerProps } from "./upstream-kind-picker.tsx";

export function UpstreamKindCards({ idPrefix, kind, onChange }: IUpstreamKindPickerProps) {
  return (
    <div className="flex w-full flex-col gap-12">
      <h3 className="text-heading-3 text-text-primary">What are you connecting?</h3>
      <div role="radiogroup" aria-label="What are you connecting?" className="flex gap-12">
        {Object.values(UpstreamKinds).map((value) => {
          const isChosen = value === kind;
          return (
            <label
              key={value}
              className={`relative flex min-w-0 flex-1 cursor-pointer items-start gap-12 rounded-lg px-16 py-12 border has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-status-info ${
                isChosen
                  ? "border-text-primary bg-bg-subtle ring-1 ring-text-primary ring-inset"
                  : "border-border-default bg-bg-raised"
              }`}
            >
              <input
                type="radio"
                name={`${idPrefix}-kind`}
                value={value}
                checked={isChosen}
                className="sr-only"
                onChange={() => {
                  onChange(value);
                }}
              />
              <span
                aria-hidden="true"
                className={`mt-2 flex h-[16px] w-[16px] shrink-0 items-center justify-center rounded-full border ${
                  isChosen
                    ? "border-action-primary bg-action-primary"
                    : "border-border-strong bg-bg-raised"
                }`}
              >
                {isChosen ? (
                  <span className="h-[6px] w-[6px] rounded-full bg-action-on-primary" />
                ) : null}
              </span>
              <span className="flex min-w-0 flex-col gap-4">
                <span className="text-body-medium text-text-primary">{KIND_LABELS[value]}</span>
                <span className="text-small text-text-secondary">
                  {FLAT_KIND_DESCRIPTIONS[value]}
                </span>
              </span>
            </label>
          );
        })}
      </div>
    </div>
  );
}

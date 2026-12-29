import { IconCheck } from "./icons/check.tsx";

export interface IStepListItem<T extends number> {
  readonly id: T;
  readonly label: string;
  readonly isDone: boolean;
}

export interface IStepListProps<T extends number> {
  readonly label: string;
  readonly items: readonly IStepListItem<T>[];
  readonly currentId: T;
  readonly onSelect: (id: T) => void;
}

function markerClasses(isChecked: boolean, isCurrent: boolean): string {
  if (isChecked) {
    return "bg-action-primary text-action-on-primary";
  }
  return isCurrent
    ? "ring-[1.5px] ring-text-primary ring-inset text-text-primary"
    : "border border-border-strong text-text-tertiary";
}

export function StepList<T extends number>({
  label,
  items,
  currentId,
  onSelect,
}: IStepListProps<T>) {
  const isAllDone = items.every(({ isDone }) => isDone);

  return (
    <ol aria-label={label} className="flex w-full flex-col gap-4">
      {items.map(({ id, label: stepLabel, isDone }) => {
        const isCurrent = id === currentId;
        // The open step keeps its number, so it stands out until everything is done.
        const isChecked = isDone && (!isCurrent || isAllDone);
        return (
          <li key={id}>
            <button
              type="button"
              aria-current={isCurrent ? "step" : undefined}
              onClick={() => {
                onSelect(id);
              }}
              className={`flex w-full cursor-pointer items-center gap-8 rounded-sm text-left text-body-medium transition-colors ${
                isDone || isCurrent
                  ? "text-text-primary"
                  : "text-text-tertiary hover:text-text-primary"
              }`}
            >
              <span
                aria-hidden="true"
                className={`flex h-[24px] w-[24px] shrink-0 items-center justify-center rounded-full text-small-medium ${markerClasses(isChecked, isCurrent)}`}
              >
                {isChecked ? <IconCheck size={14} /> : id}
              </span>
              <span>
                {stepLabel}
                {isDone ? <span className="sr-only">, done</span> : null}
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

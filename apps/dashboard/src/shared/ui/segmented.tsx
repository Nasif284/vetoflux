export interface ISegmentItem<T extends string> {
  readonly id: T;
  readonly label: string;
}

export interface ISegmentedProps<T extends string> {
  readonly label: string;
  readonly items: readonly ISegmentItem<T>[];
  readonly activeId: T;
  readonly onSelect: (id: T) => void;
}

export function Segmented<T extends string>({
  label,
  items,
  activeId,
  onSelect,
}: ISegmentedProps<T>) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex items-center self-start rounded-md bg-bg-muted p-2"
    >
      {items.map((item) => {
        const active = item.id === activeId;
        return (
          <button
            key={item.id}
            type="button"
            aria-pressed={active}
            onClick={() => {
              onSelect(item.id);
            }}
            className={`rounded-sm px-12 py-6 whitespace-nowrap transition-colors cursor-pointer ${
              active
                ? "border border-border-default bg-bg-raised text-small-medium text-text-primary"
                : "text-small text-text-secondary hover:text-text-primary"
            }`}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}

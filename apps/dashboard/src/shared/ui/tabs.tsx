import type { KeyboardEvent, ReactNode } from "react";
import { SidebarCount } from "./sidebar-count.tsx";

export interface ITabItem<T extends string> {
  readonly id: T;
  readonly label: string;
  readonly count?: number;
}

export interface ITabsProps<T extends string> {
  /** Shared with the `TabPanel`, so the tab and its panel can point at each other. */
  readonly idPrefix: string;
  readonly label: string;
  readonly items: readonly ITabItem<T>[];
  readonly activeId: T;
  readonly onSelect: (id: T) => void;
}

export interface ITabPanelProps {
  readonly idPrefix: string;
  readonly activeId: string;
  readonly className?: string;
  readonly children: ReactNode;
}

function tabId(idPrefix: string, id: string): string {
  return `${idPrefix}-tab-${id}`;
}

function panelId(idPrefix: string, id: string): string {
  return `${idPrefix}-panel-${id}`;
}

function targetIndex(key: string, index: number, length: number): number | undefined {
  switch (key) {
    case "ArrowRight":
      return (index + 1) % length;
    case "ArrowLeft":
      return (index - 1 + length) % length;
    case "Home":
      return 0;
    case "End":
      return length - 1;
    default:
      return undefined;
  }
}

export function Tabs<T extends string>({
  idPrefix,
  label,
  items,
  activeId,
  onSelect,
}: ITabsProps<T>) {
  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const nextIndex = targetIndex(event.key, index, items.length);
    const next = nextIndex === undefined ? undefined : items[nextIndex];
    if (next === undefined) {
      return;
    }
    event.preventDefault();
    document.getElementById(tabId(idPrefix, next.id))?.focus();
    onSelect(next.id);
  }

  return (
    <div
      role="tablist"
      aria-label={label}
      className="flex w-full items-start border-b border-border-default"
    >
      {items.map((item, index) => {
        const active = item.id === activeId;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            id={tabId(idPrefix, item.id)}
            aria-selected={active}
            aria-controls={active ? panelId(idPrefix, item.id) : undefined}
            tabIndex={active ? 0 : -1}
            onClick={() => {
              onSelect(item.id);
            }}
            onKeyDown={(event) => {
              handleKeyDown(event, index);
            }}
            className={`flex flex-col px-12 text-body-medium transition-colors cursor-pointer ${
              active ? "text-text-primary" : "text-text-secondary hover:text-text-primary"
            }`}
          >
            <span className="flex h-control items-center gap-6 px-2 whitespace-nowrap">
              {item.label}
              <SidebarCount value={item.count} />
            </span>
            <span
              aria-hidden="true"
              className={`h-[2px] w-full ${active ? "bg-action-primary" : "bg-transparent"}`}
            />
          </button>
        );
      })}
    </div>
  );
}

export function TabPanel({ idPrefix, activeId, className = "", children }: ITabPanelProps) {
  return (
    <div
      role="tabpanel"
      id={panelId(idPrefix, activeId)}
      aria-labelledby={tabId(idPrefix, activeId)}
      className={className}
    >
      {children}
    </div>
  );
}

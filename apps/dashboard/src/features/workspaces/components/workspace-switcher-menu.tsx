import { useEffect, useRef, useState } from "react";
import { IconCheck } from "../../../shared/ui/icons/check.tsx";
import { IconPlus } from "../../../shared/ui/icons/plus.tsx";
import { WorkspaceSwitcher } from "../../../shared/ui/workspace-switcher.tsx";
import { ROLE_LABELS } from "../constants/roles.ts";
import type { WorkspaceRole, WorkspaceSummary } from "../interfaces/workspaces.interfaces.ts";

export interface WorkspaceSwitcherMenuProps {
  readonly currentName: string;
  readonly currentSlug: string;
  readonly currentRole?: WorkspaceRole;
  readonly workspaces: readonly WorkspaceSummary[];
  readonly onSelectWorkspace: (slug: string) => void;
  readonly onCreateWorkspace: () => void;
}

export function WorkspaceSwitcherMenu({
  currentName,
  currentSlug,
  currentRole,
  workspaces,
  onSelectWorkspace,
  onCreateWorkspace,
}: WorkspaceSwitcherMenuProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.querySelector("button")?.focus();
      }
    };
    const handleMouseDown = (event: MouseEvent) => {
      if (
        containerRef.current !== null &&
        event.target instanceof Node &&
        !containerRef.current.contains(event.target)
      ) {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handleMouseDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handleMouseDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative w-full">
      <div ref={triggerRef}>
        <WorkspaceSwitcher
          name={currentName}
          subtitle={
            currentSlug.length > 0 && currentRole !== undefined
              ? `${currentSlug} · ${ROLE_LABELS[currentRole]}`
              : "Switch workspace"
          }
          expanded={open}
          onClick={() => {
            setOpen((prev) => !prev);
          }}
        />
      </div>
      {open ? (
        <div
          role="menu"
          aria-label="Workspaces"
          className="absolute left-0 top-full z-40 mt-4 flex w-[280px] flex-col rounded-lg border border-border-default bg-bg-page p-6 shadow-overlay"
        >
          {workspaces.map((ws) => {
            const isCurrent = ws.slug === currentSlug;
            return (
              <button
                key={ws.id}
                type="button"
                role="menuitem"
                aria-current={isCurrent ? "true" : undefined}
                onClick={() => {
                  setOpen(false);
                  onSelectWorkspace(ws.slug);
                }}
                className={`flex w-full items-center gap-8 rounded-md p-8 text-left transition-colors cursor-pointer ${
                  isCurrent ? "bg-bg-subtle" : "hover:bg-bg-subtle"
                }`}
              >
                <span className="flex min-w-0 flex-1 flex-col gap-2">
                  <span className="truncate text-body-medium text-text-primary">{ws.name}</span>
                  <span className="truncate text-small text-text-tertiary">
                    {ws.slug} · {ROLE_LABELS[ws.role]}
                  </span>
                </span>
                {isCurrent ? (
                  <IconCheck size={16} className="shrink-0 text-text-primary" />
                ) : null}
              </button>
            );
          })}
          <div className="my-4 h-[1px] w-full bg-border-default" />
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onCreateWorkspace();
            }}
            className="flex w-full items-center gap-8 rounded-md p-8 text-left text-body text-text-primary transition-colors cursor-pointer hover:bg-bg-subtle"
          >
            <IconPlus size={16} className="shrink-0 text-text-primary" />
            <span>Create workspace</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}

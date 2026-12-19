import { useEffect, useRef, useState } from "react";
import { Avatar } from "../../../shared/ui/avatar.tsx";
import { Banner } from "../../../shared/ui/banner.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { IconChevronsUpDown } from "../../../shared/ui/icons/chevrons-up-down.tsx";
import { IconLogout } from "../../../shared/ui/icons/logout.tsx";
import { Menu, MenuItem } from "../../../shared/ui/menu.tsx";
import { useSignOut } from "../../auth/index.ts";
import { ROLE_LABELS } from "../constants/roles.ts";
import type { WorkspaceRole } from "../interfaces/workspaces.interfaces.ts";
import { mapSignOutError } from "../messages/workspaces.messages.ts";

export interface AccountMenuProps {
  readonly displayName: string;
  readonly email: string;
  readonly role?: WorkspaceRole;
}

function getInitials(displayName: string, email: string): string {
  const source = displayName.trim() || email.trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]?.charAt(0) ?? ""}${parts[1]?.charAt(0) ?? ""}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase() || "U";
}

export function AccountMenu({ displayName, email, role }: AccountMenuProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const signOutMutation = useSignOut();
  const signOutError = signOutMutation.isError ? mapSignOutError(signOutMutation.error) : null;

  useEffect(() => {
    if (!open) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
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
    <div ref={containerRef} className="relative w-full border-t border-border-default pt-8">
      {signOutError !== null ? (
        <div className="mb-8">
          <Banner
            tone={signOutError.tone}
            title={signOutError.title}
            message={signOutError.message}
            role="alert"
            action={
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  signOutMutation.mutate();
                }}
              >
                Retry
              </Button>
            }
          />
        </div>
      ) : null}
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          setOpen((prev) => !prev);
        }}
        className="flex w-full items-center gap-8 rounded-md p-8 text-left transition-colors cursor-pointer hover:bg-bg-muted"
      >
        <Avatar size="md" initials={getInitials(displayName, email)} />
        <span className="flex min-w-0 flex-1 flex-col items-start">
          <span className="w-full truncate text-body-medium text-text-primary">{displayName}</span>
          <span className="w-full truncate text-small text-text-secondary">
            {role !== undefined ? `${ROLE_LABELS[role]} · ${email}` : email}
          </span>
        </span>
        <IconChevronsUpDown size={16} className="shrink-0 text-text-secondary" />
      </button>
      {open ? (
        <div className="absolute bottom-full left-0 z-40 mb-4 w-full">
          <Menu ariaLabel="Account menu">
            <MenuItem
              label="Sign out"
              variant="danger"
              icon={<IconLogout size={16} />}
              disabled={signOutMutation.isPending}
              onClick={() => {
                setOpen(false);
                signOutMutation.mutate();
              }}
            />
          </Menu>
        </div>
      ) : null}
    </div>
  );
}

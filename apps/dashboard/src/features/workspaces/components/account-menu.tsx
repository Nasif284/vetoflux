import { useCallback, useRef, useState } from "react";
import { Avatar } from "../../../shared/ui/avatar.tsx";
import { Banner } from "../../../shared/ui/banner.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { IconLogout } from "../../../shared/ui/icons/logout.tsx";
import { Menu, MenuItem } from "../../../shared/ui/menu.tsx";
import { useSignOut } from "../../auth/index.ts";
import { ROLE_LABELS } from "../constants/roles.ts";
import { useMenuNavigation } from "../hooks/use-menu-navigation.ts";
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
  const triggerRef = useRef<HTMLButtonElement>(null);
  const signOutMutation = useSignOut();
  const signOutError = signOutMutation.isError ? mapSignOutError(signOutMutation.error) : null;

  const closeMenu = useCallback(() => {
    setOpen(false);
  }, []);

  const returnFocus = useCallback(() => {
    triggerRef.current?.focus();
  }, []);

  useMenuNavigation(open, containerRef, closeMenu, returnFocus);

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
        ref={triggerRef}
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
          <span className="w-full text-body-medium text-text-primary">{displayName}</span>
          {role !== undefined ? (
            <span className="w-full text-small text-text-secondary">{ROLE_LABELS[role]} ·</span>
          ) : null}
          <span className="w-full break-all text-small text-text-secondary">{email}</span>
        </span>
        <span aria-hidden="true" className="shrink-0 text-body text-text-secondary">
          ⋯
        </span>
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

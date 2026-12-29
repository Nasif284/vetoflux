import type { ReactNode } from "react";
import { AppTopBar } from "../../../shared/ui/app-top-bar.tsx";
import { IconChevronRight } from "../../../shared/ui/icons/chevron-right.tsx";

export interface IWorkspaceBreadcrumb {
  readonly section: string;
  readonly current: string;
}

export interface IWorkspacePageProps {
  /** Left out when no workspace is open. */
  readonly breadcrumb?: IWorkspaceBreadcrumb;
  readonly children: ReactNode;
}

export function WorkspacePage({ breadcrumb, children }: IWorkspacePageProps) {
  return (
    <>
      <AppTopBar
        left={
          breadcrumb !== undefined ? (
            <nav aria-label="Breadcrumb" className="flex items-center gap-6">
              <span className="text-body text-text-secondary">{breadcrumb.section}</span>
              <IconChevronRight size={14} className="text-text-tertiary" />
              <span aria-current="page" className="text-body-medium text-text-primary">
                {breadcrumb.current}
              </span>
            </nav>
          ) : null
        }
      />
      <main className="flex flex-1 flex-col gap-24 px-32 py-24">{children}</main>
    </>
  );
}

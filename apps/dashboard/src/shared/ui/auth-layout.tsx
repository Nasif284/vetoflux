import type { ReactNode } from "react";
import { Logo } from "./logo.tsx";
import { Panel } from "./panel.tsx";

export interface AuthLayoutProps {
  readonly title: string;
  readonly subtitle?: string;
  readonly footer?: ReactNode;
  readonly children: ReactNode;
}

export function AuthLayout({ title, subtitle, footer, children }: AuthLayoutProps) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-bg-subtle px-4 py-10">
      <div className="flex w-full max-w-[400px] flex-col items-center gap-6">
        <Logo variant="horizontal" size="md" />
        <Panel className="w-full">
          <div className="mb-5 flex flex-col gap-1">
            <h1 className="text-xl leading-7 font-semibold tracking-tight text-text-primary">
              {title}
            </h1>
            {subtitle !== undefined ? (
              <p className="text-sm leading-5 text-text-secondary">{subtitle}</p>
            ) : null}
          </div>
          {children}
        </Panel>
        {footer !== undefined ? (
          <div className="text-center text-xs leading-4 text-text-secondary">{footer}</div>
        ) : null}
      </div>
    </main>
  );
}

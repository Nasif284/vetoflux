import { Check, CheckCircle2, Clock, XCircle } from "lucide-react";
import type { ReactNode } from "react";
import { Logo } from "./logo.tsx";

export interface AuthLayoutProps {
  readonly title: string;
  readonly subtitle?: string;
  readonly footer?: ReactNode;
  readonly children: ReactNode;
}

function AuthStorySide() {
  return (
    <aside
      aria-hidden="true"
      className="vf-dark hidden lg:flex lg:flex-1 flex-col justify-center gap-8 bg-bg-page p-16 text-text-primary"
    >
      <p className="max-w-[520px] text-2xl leading-8 font-semibold tracking-tight text-text-primary">
        “We gave our support agent refunds on day one, because anything over ₹1,000 waits for a
        person.”
      </p>
      <p className="text-xs leading-4 text-text-secondary">
        How teams use Vetoflux · refunds with a human in the loop
      </p>

      <div className="w-full max-w-[520px] overflow-hidden rounded-lg border border-border-default bg-bg-raised">
        <div className="flex items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm leading-5 font-medium text-text-primary">
              Refund INR 2,500 · order 881
            </p>
            <p className="truncate text-xs leading-4 text-text-secondary">
              support-bot → create_refund · refund-over-limit
            </p>
          </div>
          <div className="inline-flex shrink-0 items-center gap-1.5 rounded-sm bg-status-held-bg px-2 py-0.5 text-xs leading-4">
            <Clock size={14} strokeWidth={1.5} className="text-status-held" />
            <span className="font-mono text-status-held">1:40</span>
            <span className="text-text-secondary">left to decide</span>
          </div>
        </div>
        <div className="flex items-center gap-2 border-t border-border-default bg-bg-subtle px-4 py-3">
          <span className="inline-flex h-7 items-center gap-1.5 rounded-md bg-action-primary px-2 py-1 text-xs leading-4 font-medium text-action-on-primary">
            <CheckCircle2 size={14} strokeWidth={1.5} />
            Approve
          </span>
          <span className="inline-flex h-7 items-center gap-1.5 rounded-md border border-border-strong bg-bg-raised px-2 py-1 text-xs leading-4 font-medium text-text-primary">
            <XCircle size={14} strokeWidth={1.5} />
            Reject
          </span>
          <span className="ml-auto inline-flex h-7 items-center px-2 py-1 text-xs leading-4 font-medium text-text-primary">
            View details
          </span>
        </div>
      </div>

      <ul className="flex flex-col gap-2 text-sm leading-5 text-text-secondary">
        <li className="flex items-center gap-2">
          <Check size={16} strokeWidth={1.5} className="shrink-0 text-text-primary" />
          <span>Safe calls pass in under 15 ms</span>
        </li>
        <li className="flex items-center gap-2">
          <Check size={16} strokeWidth={1.5} className="shrink-0 text-text-primary" />
          <span>Risky calls wait for a person</span>
        </li>
        <li className="flex items-center gap-2">
          <Check size={16} strokeWidth={1.5} className="shrink-0 text-text-primary" />
          <span>Every decision is on the record</span>
        </li>
      </ul>
    </aside>
  );
}

export function AuthLayout({ title, subtitle, footer, children }: AuthLayoutProps) {
  return (
    <div className="flex min-h-screen w-full bg-bg-page">
      <div className="flex flex-1 flex-col justify-between bg-bg-page px-6 py-8 sm:px-12 sm:py-10">
        <header className="flex w-full items-center">
          <Logo variant="horizontal" size="md" />
        </header>

        <main className="flex flex-1 items-center justify-center py-8">
          <div className="flex w-full max-w-[380px] flex-col gap-5">
            <div className="flex flex-col gap-2">
              <h1 className="text-2xl leading-8 font-semibold tracking-tight text-text-primary">
                {title}
              </h1>
              {subtitle !== undefined ? (
                <p className="text-sm leading-5 text-text-secondary">{subtitle}</p>
              ) : null}
            </div>
            {children}
            {footer !== undefined ? (
              <div className="text-center text-xs leading-4 text-text-secondary">{footer}</div>
            ) : null}
          </div>
        </main>

        <footer className="flex w-full items-center">
          <p className="text-xs leading-4 text-text-tertiary">© 2026 Vetoflux</p>
        </footer>
      </div>

      <AuthStorySide />
    </div>
  );
}

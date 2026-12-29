import type { ReactNode } from "react";
import { ApprovalCard } from "./approval-card.tsx";
import { IconCheck } from "./icons/check.tsx";
import { Logo } from "./logo.tsx";

export interface IAuthLayoutProps {
  readonly title?: string;
  readonly subtitle?: string;
  readonly footer?: ReactNode;
  readonly children: ReactNode;
}

function AuthStorySide() {
  return (
    <aside
      aria-hidden="true"
      className="vf-dark hidden lg:flex lg:flex-1 flex-col justify-center gap-32 bg-bg-page p-64 text-text-primary"
    >
      <p className="max-w-[520px] text-heading-1 text-text-primary">
        “We gave our support agent refunds on day one, because anything over ₹1,000 waits for a
        person.”
      </p>
      <p className="text-small text-text-secondary">
        How teams use Vetoflux · refunds with a human in the loop
      </p>

      <ApprovalCard
        title="Refund INR 2,500 · order 881"
        subtitle="support-bot → create_refund · refund-over-limit"
        countdown="1:40"
        countdownLabel="left to decide"
      />

      <ul className="flex flex-col gap-8 text-body text-text-secondary">
        <li className="flex items-center gap-8">
          <span className="shrink-0 text-text-primary">
            <IconCheck size={16} />
          </span>
          <span>Safe calls pass in under 15 ms</span>
        </li>
        <li className="flex items-center gap-8">
          <span className="shrink-0 text-text-primary">
            <IconCheck size={16} />
          </span>
          <span>Risky calls wait for a person</span>
        </li>
        <li className="flex items-center gap-8">
          <span className="shrink-0 text-text-primary">
            <IconCheck size={16} />
          </span>
          <span>Every decision is on the record</span>
        </li>
      </ul>
    </aside>
  );
}

export function AuthLayout({ title, subtitle, footer, children }: IAuthLayoutProps) {
  return (
    <div className="flex min-h-screen w-full bg-bg-page">
      <div className="flex flex-1 flex-col justify-between bg-bg-page px-48 py-40">
        <header className="flex w-full items-center">
          <Logo variant="horizontal" size="md" />
        </header>

        <main className="flex flex-1 items-center justify-center py-32">
          <div className="flex w-full max-w-[380px] flex-col gap-20">
            {title !== undefined ? (
              <div className="flex flex-col gap-8">
                <h1 className="text-heading-1 text-text-primary">{title}</h1>
                {subtitle !== undefined ? (
                  <p className="text-body text-text-secondary">{subtitle}</p>
                ) : null}
              </div>
            ) : null}
            {children}
            {footer !== undefined ? (
              <div className="flex items-center justify-center gap-4 text-small text-text-secondary">
                {footer}
              </div>
            ) : null}
          </div>
        </main>

        <footer className="flex w-full items-center">
          <p className="text-small text-text-tertiary">© 2026 Vetoflux</p>
        </footer>
      </div>

      <AuthStorySide />
    </div>
  );
}

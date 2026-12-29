import { useId, type ReactNode } from "react";

export interface ICardProps {
  readonly title: string;
  readonly description?: string;
  readonly action?: ReactNode;
  readonly className?: string;
  readonly children: ReactNode;
}

export function Card({ title, description, action, className = "", children }: ICardProps) {
  const titleId = useId();

  return (
    <section
      aria-labelledby={titleId}
      className={`flex w-full flex-col gap-16 rounded-lg border border-border-default bg-bg-raised p-20 ${className}`.trim()}
    >
      <div className="flex w-full items-start gap-12">
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <h2 id={titleId} className="text-heading-3 text-text-primary">
            {title}
          </h2>
          {description !== undefined ? (
            <p className="text-small text-text-secondary">{description}</p>
          ) : null}
        </div>
        {action !== undefined ? <div className="shrink-0">{action}</div> : null}
      </div>
      {children}
    </section>
  );
}

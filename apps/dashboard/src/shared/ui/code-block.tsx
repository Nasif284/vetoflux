import type { ReactNode } from "react";
import { CopyButton } from "./copy-button.tsx";

export interface ICodeBlockProps {
  /** Shown in the header: a file name or a language. */
  readonly title: string;
  /** What the copy button copies, and what is shown when there are no children. */
  readonly code: string;
  readonly copyLabel: string;
  /** Shown in place of `code`, with long lines wrapped so that none runs out of sight. */
  readonly children?: ReactNode;
}

export function CodeBlock({ title, code, copyLabel, children }: ICodeBlockProps) {
  return (
    <div className="w-full overflow-hidden rounded-lg bg-bg-inverse">
      <div className="flex items-center gap-16 border-b border-text-secondary px-16 py-8">
        <span className="min-w-0 flex-1 font-mono text-mono-small wrap-anywhere text-text-tertiary">
          {title}
        </span>
        <CopyButton value={code} label={copyLabel} className="-my-6 -mr-6 text-text-tertiary" />
      </div>
      <pre
        className={`px-16 py-12 font-mono text-mono text-text-inverse ${
          children === undefined ? "overflow-x-auto" : "wrap-anywhere whitespace-pre-wrap"
        }`}
      >
        {children ?? code}
      </pre>
    </div>
  );
}

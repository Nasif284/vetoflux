import { CopyButton } from "./copy-button.tsx";

export interface CodeBlockProps {
  /** Shown in the header: a file name or a language. */
  readonly title: string;
  readonly code: string;
  readonly copyLabel: string;
}

export function CodeBlock({ title, code, copyLabel }: CodeBlockProps) {
  return (
    <div className="w-full overflow-hidden rounded-lg bg-bg-inverse">
      <div className="flex items-center gap-16 border-b border-text-secondary px-16 py-8">
        <span className="min-w-0 flex-1 font-mono text-mono-small text-text-tertiary">{title}</span>
        <CopyButton value={code} label={copyLabel} className="-my-6 -mr-6 text-text-tertiary" />
      </div>
      <pre className="overflow-x-auto px-16 py-12 font-mono text-mono text-text-inverse">
        {code}
      </pre>
    </div>
  );
}

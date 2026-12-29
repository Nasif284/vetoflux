import type { ReactNode } from "react";

export interface IFormFieldProps {
  readonly id: string;
  readonly label: string;
  readonly help?: string;
  readonly error?: string;
  readonly className?: string;
  readonly children: ReactNode;
}

export function fieldDescribedBy(id: string, help?: string, error?: string): string | undefined {
  if (error !== undefined) {
    return `${id}-error`;
  }
  if (help !== undefined) {
    return `${id}-help`;
  }
  return undefined;
}

export function FormField({ id, label, help, error, className = "", children }: IFormFieldProps) {
  return (
    <div className={`flex flex-col gap-6 w-full ${className}`.trim()}>
      <label htmlFor={id} className="text-small-medium text-text-primary">
        {label}
      </label>
      {children}
      {error !== undefined ? (
        <p id={`${id}-error`} role="alert" className="text-small text-status-blocked">
          {error}
        </p>
      ) : help !== undefined ? (
        <p id={`${id}-help`} className="text-small text-text-secondary">
          {help}
        </p>
      ) : null}
    </div>
  );
}

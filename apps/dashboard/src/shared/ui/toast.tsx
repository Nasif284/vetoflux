import { IconCheckCircle } from "./icons/check-circle.tsx";
import { IconX } from "./icons/x.tsx";

export interface IToastProps {
  readonly title: string;
  readonly message: string;
  readonly onClose: () => void;
}

export function Toast({ title, message, onClose }: IToastProps) {
  return (
    <div
      role="status"
      className="fixed right-32 bottom-32 z-50 flex w-[420px] items-start gap-12 rounded-lg bg-bg-inverse px-16 py-12 text-text-inverse shadow-overlay"
    >
      <IconCheckCircle size={16} className="shrink-0" />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <p className="text-small-medium wrap-anywhere">{title}</p>
        <p className="text-small">{message}</p>
      </div>
      <button
        type="button"
        aria-label="Dismiss"
        onClick={onClose}
        className="flex h-control-sm w-[28px] shrink-0 cursor-pointer items-center justify-center rounded-md transition-opacity hover:opacity-70"
      >
        <IconX size={16} />
      </button>
    </div>
  );
}

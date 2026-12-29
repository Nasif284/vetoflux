import { useEffect, useState, type ReactNode } from "react";
import { Toast } from "./toast.tsx";
import { ToastContext, type IToastContent } from "./use-toast.ts";

export interface IToastProviderProps {
  readonly children: ReactNode;
}

const VISIBLE_MS = 8_000;

/** Shows one toast at a time: a new one takes the place of the last. */
export function ToastProvider({ children }: IToastProviderProps) {
  const [toast, setToast] = useState<IToastContent | null>(null);

  useEffect(() => {
    if (toast === null) {
      return;
    }
    const timer = window.setTimeout(() => {
      setToast(null);
    }, VISIBLE_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [toast]);

  return (
    <ToastContext value={setToast}>
      {children}
      {toast !== null ? (
        <Toast
          title={toast.title}
          message={toast.message}
          onClose={() => {
            setToast(null);
          }}
        />
      ) : null}
    </ToastContext>
  );
}

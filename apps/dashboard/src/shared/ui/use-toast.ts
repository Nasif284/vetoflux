import { createContext, useContext } from "react";

export interface IToastContent {
  readonly title: string;
  readonly message: string;
}

export type ShowToast = (toast: IToastContent) => void;

export const ToastContext = createContext<ShowToast | null>(null);

export function useToast(): ShowToast {
  const showToast = useContext(ToastContext);
  if (showToast === null) {
    throw new Error("useToast must be used within ToastProvider");
  }
  return showToast;
}

import { useState } from "react";

export interface IOpenParts {
  readonly isOpen: (field: string) => boolean;
  readonly open: (field: string) => void;
}

/** `view` names what is compared, so opening a part never counts for another definition. */
export function useOpenParts(view: string): IOpenParts {
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());

  return {
    isOpen: (field) => opened.has(`${view}|${field}`),
    open: (field) => {
      setOpened((current) => new Set(current).add(`${view}|${field}`));
    },
  };
}

import { IconInfo } from "../../../shared/ui/icons/info.tsx";

export interface INoteProps {
  readonly text: string;
}

export function Note({ text }: INoteProps) {
  return (
    <div className="flex w-full items-start gap-8 text-text-tertiary">
      <IconInfo size={16} className="shrink-0" />
      <p className="min-w-0 flex-1 text-small">{text}</p>
    </div>
  );
}

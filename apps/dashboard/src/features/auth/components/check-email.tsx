import { Button } from "../../../shared/ui/button.tsx";

export interface CheckEmailProps {
  readonly email: string;
  readonly onReset: () => void;
}

export function CheckEmail({ email, onReset }: CheckEmailProps) {
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm leading-5 text-text-secondary">
        We sent a link to <span className="font-medium text-text-primary">{email}</span>. It works
        for 60 minutes.
      </p>
      <div className="flex items-center gap-2 text-xs leading-4 text-text-secondary">
        <span>Wrong email?</span>
        <Button variant="ghost" size="sm" onClick={onReset}>
          Use a different email
        </Button>
      </div>
    </div>
  );
}

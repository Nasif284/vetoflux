import { Button } from "../../../shared/ui/button.tsx";

export interface ICheckEmailProps {
  readonly email: string;
  readonly onReset: () => void;
}

export function CheckEmail({ email, onReset }: ICheckEmailProps) {
  return (
    <div className="flex flex-col gap-16">
      <p className="text-body text-text-secondary">
        We sent a link to <span className="text-body-medium text-text-primary">{email}</span>. It
        works for 60 minutes.
      </p>
      <div className="flex items-center gap-8 text-small text-text-secondary">
        <span>Wrong email?</span>
        <Button variant="ghost" size="sm" onClick={onReset}>
          Use a different email
        </Button>
      </div>
    </div>
  );
}

import { Banner } from "../../../shared/ui/banner.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { Logo } from "../../../shared/ui/logo.tsx";
import { BOOT_FAILED_BANNER } from "../messages/auth.messages.ts";

export interface IBootFailedProps {
  readonly onRetry: () => void;
}

export function BootFailed({ onRetry }: IBootFailedProps) {
  return (
    <div className="flex min-h-screen flex-col justify-between bg-bg-page px-48 py-40">
      <header className="flex w-full items-center">
        <Logo variant="horizontal" size="md" />
      </header>
      <main className="flex flex-1 items-center justify-center py-32">
        <div className="w-full max-w-[380px]">
          <Banner
            tone={BOOT_FAILED_BANNER.tone}
            title={BOOT_FAILED_BANNER.title}
            message={BOOT_FAILED_BANNER.message}
            action={
              <Button variant="ghost" size="sm" onClick={onRetry}>
                Retry
              </Button>
            }
          />
        </div>
      </main>
      <footer className="flex w-full items-center">
        <p className="text-small text-text-tertiary">© 2026 Vetoflux</p>
      </footer>
    </div>
  );
}

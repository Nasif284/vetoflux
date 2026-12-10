import { Banner } from "../../../shared/ui/banner.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { Logo } from "../../../shared/ui/logo.tsx";

export interface BootFailedPageProps {
  readonly onRetry: () => void;
  readonly retrying?: boolean;
}

export function BootFailedPage({ onRetry, retrying = false }: BootFailedPageProps) {
  return (
    <div className="flex min-h-screen flex-col justify-between bg-bg-page px-48 py-40">
      <header className="flex w-full items-center">
        <Logo variant="horizontal" size="md" />
      </header>
      <main className="flex flex-1 items-center justify-center py-32">
        <div className="w-full max-w-[380px]">
          <Banner
            tone="blocked"
            title="Can't reach Vetoflux"
            message="Check your connection, then try again."
            action={
              <Button variant="ghost" size="sm" onClick={onRetry} loading={retrying}>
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

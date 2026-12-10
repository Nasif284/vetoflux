import { useNavigate } from "react-router";
import { Button } from "../../../shared/ui/button.tsx";
import { SystemPage } from "../../../shared/ui/system-page.tsx";

export interface NotFoundPageProps {
  readonly homePath?: string;
}

export function NotFoundPage({ homePath = "/" }: NotFoundPageProps) {
  const navigate = useNavigate();

  return (
    <SystemPage
      code="404 · Not found"
      title="Page not found"
      description="This page doesn't exist or has moved."
      actions={
        <Button
          variant="primary"
          className="w-full"
          onClick={() => {
            void navigate(homePath);
          }}
        >
          Go to home
        </Button>
      }
    />
  );
}

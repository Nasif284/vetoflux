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
      title="We can’t find that page"
      description="The link may be old, or this page does not exist."
      actions={
        <Button
          variant="primary"
          onClick={() => {
            void navigate(homePath);
          }}
        >
          Go home
        </Button>
      }
    />
  );
}

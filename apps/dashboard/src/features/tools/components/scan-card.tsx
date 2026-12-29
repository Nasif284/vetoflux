import { Card } from "../../../shared/ui/card.tsx";

export interface IScanCardProps {
  readonly hasFindings: boolean;
}

export function ScanCard({ hasFindings }: IScanCardProps) {
  return (
    <Card
      title="Scan findings"
      description={hasFindings ? "This page can’t show scan findings yet" : "Not scanned yet"}
    >
      <p className="text-small text-text-secondary">
        {hasFindings
          ? "Vetoflux scanned this definition, but the result can’t be read here. Don’t approve it here."
          : "Vetoflux does not check definitions for hidden instructions yet, so read the text yourself."}
      </p>
    </Card>
  );
}

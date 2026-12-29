import { Button } from "../../../shared/ui/button.tsx";

export interface IShowAllLinesProps {
  readonly lines: number;
  readonly onOpen: () => void;
}

const NUMBER_FORMAT = new Intl.NumberFormat("en-US");

export function ShowAllLines({ lines, onOpen }: IShowAllLinesProps) {
  return (
    <div className="flex">
      <Button variant="secondary" size="sm" onClick={onOpen}>
        {`Show all ${NUMBER_FORMAT.format(lines)} lines`}
      </Button>
    </div>
  );
}

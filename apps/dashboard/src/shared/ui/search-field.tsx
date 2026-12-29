import { IconSearch } from "./icons/search.tsx";

export interface ISearchFieldProps {
  /** The placeholder, and the name that a screen reader says. */
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
}

export function SearchField({ label, value, onChange }: ISearchFieldProps) {
  return (
    <div className="flex h-[32px] w-full shrink-0 items-center gap-8 rounded-md border border-border-default bg-bg-subtle px-8 py-6 focus-within:border-text-primary">
      <IconSearch size={16} className="shrink-0 text-text-tertiary" />
      <input
        type="text"
        aria-label={label}
        placeholder={label}
        value={value}
        autoComplete="off"
        onChange={(event) => {
          onChange(event.target.value);
        }}
        onKeyDown={(event) => {
          // Enter in a text input would submit the form that the filter sits in.
          if (event.key === "Enter") {
            event.preventDefault();
          }
        }}
        className="w-full min-w-0 bg-transparent text-body text-text-primary placeholder:text-text-tertiary focus:outline-none"
      />
    </div>
  );
}

import type { IIconProps } from "./alert.tsx";

export function IconChevronsUpDown({ size = 16, className }: IIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className={className}
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        d="M5.33333 6L8 3.33333L10.6667 6M5.33333 10L8 12.6667L10.6667 10"
        stroke="currentColor"
        strokeWidth="1.33333"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

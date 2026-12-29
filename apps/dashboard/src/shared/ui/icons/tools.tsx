import type { IIconProps } from "./alert.tsx";

export function IconTools({ size = 16, className }: IIconProps) {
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
        d="M2.66667 5V11L8 14L13.3333 11V5L8 2L2.66667 5ZM13.3333 5L8 8M8 14V8M2.66667 5L8 8"
        stroke="currentColor"
        strokeWidth="1.33333"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

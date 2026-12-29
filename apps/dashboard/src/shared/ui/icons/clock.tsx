import type { IIconProps } from "./alert.tsx";

export function IconClock({ size = 14, className }: IIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 14 14"
      fill="none"
      aria-hidden="true"
      className={className}
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        d="M11.9583 7C11.9583 9.73841 9.73841 11.9583 7 11.9583C4.26159 11.9583 2.04167 9.73841 2.04167 7C2.04167 4.26159 4.26159 2.04167 7 2.04167C9.73841 2.04167 11.9583 4.26159 11.9583 7Z"
        stroke="currentColor"
        strokeWidth="1.33333"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M7 4.375V7L8.75 8.16667"
        stroke="currentColor"
        strokeWidth="1.33333"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

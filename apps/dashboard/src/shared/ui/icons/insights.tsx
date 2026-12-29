import type { IIconProps } from "./alert.tsx";

export function IconInsights({ size = 16, className }: IIconProps) {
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
        d="M2.66667 2.66667V13.3333H13.3333M5.33333 10.6667V8M8 10.6667V5.33333M10.6667 10.6667V6.66667"
        stroke="currentColor"
        strokeWidth="1.33333"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

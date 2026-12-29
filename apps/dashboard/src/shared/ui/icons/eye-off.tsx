import type { IIconProps } from "./alert.tsx";

export function IconEyeOff({ size = 20, className }: IIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      className={className}
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        d="M2.08333 10C2.08333 10 5 4.58333 10 4.58333C15 4.58333 17.9167 10 17.9167 10C17.9167 10 15 15.4167 10 15.4167C5 15.4167 2.08333 10 2.08333 10Z"
        stroke="currentColor"
        strokeWidth="1.33333"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M3.33333 3.33333L16.6667 16.6667"
        stroke="currentColor"
        strokeWidth="1.33333"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

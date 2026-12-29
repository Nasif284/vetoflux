import type { IIconProps } from "./alert.tsx";

export function IconCheckCircle({ size = 20, className }: IIconProps) {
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
        d="M17.0833 10C17.0833 13.912 13.912 17.0833 10 17.0833C6.08798 17.0833 2.91667 13.912 2.91667 10C2.91667 6.08798 6.08798 2.91667 10 2.91667C13.912 2.91667 17.0833 6.08798 17.0833 10Z"
        stroke="currentColor"
        strokeWidth="1.33333"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M7.08333 10.4167L9.16667 12.5L12.9167 8.33333"
        stroke="currentColor"
        strokeWidth="1.33333"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

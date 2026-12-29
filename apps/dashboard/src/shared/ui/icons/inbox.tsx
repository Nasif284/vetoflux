import type { IIconProps } from "./alert.tsx";

export function IconInbox({ size = 18, className }: IIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 18 18"
      fill="none"
      aria-hidden="true"
      className={className}
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        d="M15 9.75V14.25H3V9.75L4.65 3.75H13.35L15 9.75ZM3 9.75H6.375L7.5 11.625H10.5L11.625 9.75H15"
        stroke="currentColor"
        strokeWidth="1.33333"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

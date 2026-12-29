import type { IIconProps } from "./alert.tsx";

export function IconHome({ size = 16, className }: IIconProps) {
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
        d="M2.66667 7L8 2.66667L13.3333 7V13.3333H9.66667V9.33333H6.33333V13.3333H2.66667V7Z"
        stroke="currentColor"
        strokeWidth="1.33333"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

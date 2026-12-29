import type { IIconProps } from "./alert.tsx";

export function IconTrendUp({ size = 14, className }: IIconProps) {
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
        d="M1.75 9.91667L5.25 6.41667L7.58333 8.75L12.25 4.08333M12.25 7.58333V4.08333H8.75"
        stroke="currentColor"
        strokeWidth="1.33333"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

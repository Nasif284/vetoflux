import type { IIconProps } from "./alert.tsx";

export function IconDollar({ size = 18, className }: IIconProps) {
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
        d="M9 2.25V15.75M12.375 5.625C11.775 4.5 10.5 3.75 9 3.75C7.125 3.75 5.625 4.725 5.625 6.3C5.625 9.75 12.75 8.25 12.75 11.7C12.75 13.275 11.25 14.25 9.15 14.25C7.65 14.25 6.225 13.5 5.625 12.3"
        stroke="currentColor"
        strokeWidth="1.33333"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

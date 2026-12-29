import type { IIconProps } from "./alert.tsx";

export function IconListChecks({ size = 18, className }: IIconProps) {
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
        d="M2.625 4.5L3.75 5.625L5.625 3.75M2.625 9L3.75 10.125L5.625 8.25M2.625 13.5L3.75 14.625L5.625 12.75M7.875 4.875H15.375M7.875 9.375H15.375M7.875 13.875H15.375"
        stroke="currentColor"
        strokeWidth="1.33333"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

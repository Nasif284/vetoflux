import type { IIconProps } from "./alert.tsx";

export function IconBell({ size = 16, className }: IIconProps) {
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
        d="M6.66667 13.6667H9.33333M4 10.6667V7.33333C4 6.27247 4.42143 5.25505 5.17157 4.50491C5.92172 3.75476 6.93913 3.33333 8 3.33333C9.06087 3.33333 10.0783 3.75476 10.8284 4.50491C11.5786 5.25505 12 6.27247 12 7.33333V10.6667L13 12H3L4 10.6667Z"
        stroke="currentColor"
        strokeWidth="1.33333"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

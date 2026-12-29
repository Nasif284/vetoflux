import type { IIconProps } from "./alert.tsx";

export function IconServer({ size = 20, className }: IIconProps) {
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
        d="M4.99998 3.33333H15C15.9205 3.33333 16.6666 4.07952 16.6666 4.99999V7.49999C16.6666 8.42047 15.9205 9.16666 15 9.16666H4.99998C4.07951 9.16666 3.33331 8.42047 3.33331 7.49999V4.99999C3.33331 4.07952 4.07951 3.33333 4.99998 3.33333ZM4.99998 10.8333H15C15.9205 10.8333 16.6666 11.5795 16.6666 12.5V15C16.6666 15.9205 15.9205 16.6667 15 16.6667H4.99998C4.07951 16.6667 3.33331 15.9205 3.33331 15V12.5C3.33331 11.5795 4.07951 10.8333 4.99998 10.8333ZM6.66669 6.25H6.67502M6.66669 13.75H6.67502"
        stroke="currentColor"
        strokeWidth="1.33333"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

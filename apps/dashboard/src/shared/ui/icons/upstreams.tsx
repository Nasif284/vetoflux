import type { IIconProps } from "./alert.tsx";

export function IconUpstreams({ size = 16, className }: IIconProps) {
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
        d="M4 2.66667H12C12.7364 2.66667 13.3333 3.26362 13.3333 4V6C13.3333 6.73638 12.7364 7.33333 12 7.33333H4C3.26362 7.33333 2.66667 6.73638 2.66667 6V4C2.66667 3.26362 3.26362 2.66667 4 2.66667Z"
        stroke="currentColor"
        strokeWidth="1.33333"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M4 8.66667H12C12.7364 8.66667 13.3333 9.26362 13.3333 10V12C13.3333 12.7364 12.7364 13.3333 12 13.3333H4C3.26362 13.3333 2.66667 12.7364 2.66667 12V10C2.66667 9.26362 3.26362 8.66667 4 8.66667Z"
        stroke="currentColor"
        strokeWidth="1.33333"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M5.33333 5H5.34M5.33333 11H5.34"
        stroke="currentColor"
        strokeWidth="1.33333"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

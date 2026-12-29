import type { IIconProps } from "./alert.tsx";

export function IconCopy({ size = 16, className }: IIconProps) {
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
        d="M7.33333 6H12C12.7364 6 13.3333 6.59695 13.3333 7.33333V12C13.3333 12.7364 12.7364 13.3333 12 13.3333H7.33333C6.59695 13.3333 6 12.7364 6 12V7.33333C6 6.59695 6.59695 6 7.33333 6Z"
        stroke="currentColor"
        strokeWidth="1.33333"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M10 6V4C10 3.64638 9.85952 3.30724 9.60948 3.05719C9.35943 2.80714 9.02029 2.66667 8.66667 2.66667H4C3.64638 2.66667 3.30724 2.80714 3.05719 3.05719C2.80714 3.30724 2.66667 3.64638 2.66667 4V8.66667C2.66667 9.02029 2.80714 9.35943 3.05719 9.60948C3.30724 9.85952 3.64638 10 4 10H6"
        stroke="currentColor"
        strokeWidth="1.33333"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

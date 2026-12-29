import type { IIconProps } from "./alert.tsx";

export function IconMail({ size = 22, className }: IIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 22 22"
      fill="none"
      aria-hidden="true"
      className={className}
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        d="M4.58333 4.58301H17.4167C18.4292 4.58301 19.25 5.40382 19.25 6.41634V15.583C19.25 16.5955 18.4292 17.4163 17.4167 17.4163H4.58333C3.57081 17.4163 2.75 16.5955 2.75 15.583V6.41634C2.75 5.40382 3.57081 4.58301 4.58333 4.58301Z"
        stroke="currentColor"
        strokeWidth="1.33333"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M2.75 6.41699L11 11.917L19.25 6.41699"
        stroke="currentColor"
        strokeWidth="1.33333"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

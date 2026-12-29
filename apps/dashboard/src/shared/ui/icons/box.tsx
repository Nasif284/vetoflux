import type { IIconProps } from "./alert.tsx";

export function IconBox({ size = 20, className }: IIconProps) {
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
        d="M3.33331 6.25V13.75L9.99998 17.5L16.6666 13.75V6.25L9.99998 2.5L3.33331 6.25ZM16.6666 6.25L9.99998 10M9.99998 17.5V10M3.33331 6.25L9.99998 10"
        stroke="currentColor"
        strokeWidth="1.33333"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

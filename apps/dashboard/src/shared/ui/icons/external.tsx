import type { IIconProps } from "./alert.tsx";

export function IconExternal({ size = 20, className }: IIconProps) {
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
        d="M16.6667 8.33333V3.33333H11.6667M16.6667 3.33333L9.16671 10.8333M15 11.6667V15C15 15.442 14.8244 15.8659 14.5119 16.1785C14.1993 16.4911 13.7754 16.6667 13.3334 16.6667H5.00004C4.55801 16.6667 4.13409 16.4911 3.82153 16.1785C3.50897 15.8659 3.33337 15.442 3.33337 15V6.66666C3.33337 6.22463 3.50897 5.80071 3.82153 5.48815C4.13409 5.17559 4.55801 4.99999 5.00004 4.99999H8.33337"
        stroke="currentColor"
        strokeWidth="1.33333"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

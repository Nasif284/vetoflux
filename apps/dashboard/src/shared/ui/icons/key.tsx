import type { IconProps } from "./alert.tsx";

export function IconKey({ size = 20, className }: IconProps) {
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
        d="M10 12.5C10 14.3409 8.50763 15.8333 6.66668 15.8333C4.82573 15.8333 3.33334 14.3409 3.33334 12.5C3.33334 10.659 4.82573 9.16666 6.66668 9.16666C8.50763 9.16666 10 10.659 10 12.5Z"
        stroke="currentColor"
        strokeWidth="1.33333"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M9.16666 10L16.6667 2.5M14.1667 5L15.8333 6.66667M12.0833 7.08333L13.75 8.75"
        stroke="currentColor"
        strokeWidth="1.33333"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

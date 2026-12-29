import type { IIconProps } from "./alert.tsx";

export function IconPolicies({ size = 16, className }: IIconProps) {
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
        d="M2.33333 4L3.33333 5L5 3.33333M2.33333 8L3.33333 9L5 7.33333M2.33333 12L3.33333 13L5 11.3333M7 4.33333H13.6667M7 8.33333H13.6667M7 12.3333H13.6667"
        stroke="currentColor"
        strokeWidth="1.33333"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

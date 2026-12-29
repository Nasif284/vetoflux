import type { IIconProps } from "./alert.tsx";

// Drawn for 22 px (page icon tiles); IconClock is drawn smaller and looks heavy when scaled up.
export function IconClockLarge({ size = 22, className }: IIconProps) {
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
        d="M18.7918 10.9997C18.7918 15.3029 15.3034 18.7913 11.0002 18.7913C6.69694 18.7913 3.2085 15.3029 3.2085 10.9997C3.2085 6.69646 6.69694 3.20801 11.0002 3.20801C15.3034 3.20801 18.7918 6.69646 18.7918 10.9997Z"
        stroke="currentColor"
        strokeWidth="1.33333"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M11 6.875V11L13.75 12.8333"
        stroke="currentColor"
        strokeWidth="1.33333"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

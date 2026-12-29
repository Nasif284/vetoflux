import type { IIconProps } from "./alert.tsx";

// Drawn for 22 px (page icon tiles); IconCheckCircle is drawn smaller and looks heavy when scaled up.
export function IconCheckCircleLarge({ size = 22, className }: IIconProps) {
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
        d="M7.7915 11.4587L10.0832 13.7503L14.2082 9.16699"
        stroke="currentColor"
        strokeWidth="1.33333"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

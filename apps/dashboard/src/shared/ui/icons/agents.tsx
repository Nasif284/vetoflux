import type { IIconProps } from "./alert.tsx";

export function IconAgents({ size = 16, className }: IIconProps) {
  // Figma keeps the stroke at 1.33 px whatever the icon size is.
  const strokeWidth = (16 / size) * 1.33333;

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
        d="M6 4.66667H10C10.7364 4.66667 11.3333 5.26362 11.3333 6V10C11.3333 10.7364 10.7364 11.3333 10 11.3333H6C5.26362 11.3333 4.66667 10.7364 4.66667 10V6C4.66667 5.26362 5.26362 4.66667 6 4.66667Z"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M6.33333 2.33333V4.33333M9.66667 2.33333V4.33333M6.33333 11.6667V13.6667M9.66667 11.6667V13.6667M2.33333 6.33333H4.33333M2.33333 9.66667H4.33333M11.6667 6.33333H13.6667M11.6667 9.66667H13.6667"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

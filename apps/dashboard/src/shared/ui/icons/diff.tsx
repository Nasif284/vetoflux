import type { IIconProps } from "./alert.tsx";

export function IconDiff({ size = 18, className }: IIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 18 18"
      fill="none"
      aria-hidden="true"
      className={className}
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        d="M6.375 4.5C6.375 5.53553 5.53553 6.375 4.5 6.375C3.46447 6.375 2.625 5.53553 2.625 4.5C2.625 3.46447 3.46447 2.625 4.5 2.625C5.53553 2.625 6.375 3.46447 6.375 4.5Z"
        stroke="currentColor"
        strokeWidth="1.33333"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M15.375 13.5C15.375 14.5355 14.5355 15.375 13.5 15.375C12.4645 15.375 11.625 14.5355 11.625 13.5C11.625 12.4645 12.4645 11.625 13.5 11.625C14.5355 11.625 15.375 12.4645 15.375 13.5Z"
        stroke="currentColor"
        strokeWidth="1.33333"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M4.5 6.375V10.5C4.5 11.2956 4.81607 12.0587 5.37868 12.6213C5.94129 13.1839 6.70435 13.5 7.5 13.5H11.625M13.5 11.625V7.5C13.5 6.70435 13.1839 5.94129 12.6213 5.37868C12.0587 4.81607 11.2956 4.5 10.5 4.5H6.375"
        stroke="currentColor"
        strokeWidth="1.33333"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

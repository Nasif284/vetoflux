import type { IIconProps } from "./alert.tsx";

export function IconKey({ size = 22, className }: IIconProps) {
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
        d="M11 13.7497C11 15.7747 9.35837 17.4163 7.33332 17.4163C5.30828 17.4163 3.66666 15.7747 3.66666 13.7497C3.66666 11.7246 5.30828 10.083 7.33332 10.083C9.35837 10.083 11 11.7246 11 13.7497Z"
        stroke="currentColor"
        strokeWidth="1.33333"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M10.0833 11L18.3333 2.75M15.5833 5.5L17.4167 7.33333M13.2917 7.79167L15.125 9.625"
        stroke="currentColor"
        strokeWidth="1.33333"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

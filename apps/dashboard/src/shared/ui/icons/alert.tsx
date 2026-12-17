export interface IconProps {
  readonly size?: number;
  readonly className?: string;
}

export function IconAlert({ size = 22, className }: IconProps) {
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
        d="M11 9.16667V12.8333M11 15.5833V15.5925M11 3.66667L2.29167 18.3333H19.7083L11 3.66667Z"
        stroke="currentColor"
        strokeWidth="1.33333"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

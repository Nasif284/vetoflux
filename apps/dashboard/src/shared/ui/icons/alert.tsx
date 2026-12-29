export interface IIconProps {
  readonly size?: number;
  readonly className?: string;
}

export function IconAlert({ size = 22, className }: IIconProps) {
  // Figma keeps the stroke at 1.33 px whatever the icon size is.
  const strokeWidth = (22 / size) * 1.33333;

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
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

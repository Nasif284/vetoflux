import type { IIconProps } from "./alert.tsx";

export function IconUsers({ size = 16, className }: IIconProps) {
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
        d="M10 6.66667C10 8.04738 8.88071 9.16667 7.5 9.16667C6.11929 9.16667 5 8.04738 5 6.66667C5 5.28596 6.11929 4.16667 7.5 4.16667C8.88071 4.16667 10 5.28596 10 6.66667Z"
        stroke="currentColor"
        strokeWidth="1.33333"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M2.5 16.6667C2.5 15.3406 3.02678 14.0688 3.96447 13.1311C4.90215 12.1935 6.17392 11.6667 7.5 11.6667C8.82608 11.6667 10.0979 12.1935 11.0355 13.1311C11.9732 14.0688 12.5 15.3406 12.5 16.6667M13.3333 4.16667C13.9964 4.16667 14.6323 4.43006 15.1011 4.8989C15.5699 5.36774 15.8333 6.00363 15.8333 6.66667C15.8333 7.32971 15.5699 7.96559 15.1011 8.43443C14.6323 8.90328 13.9964 9.16667 13.3333 9.16667M15.4167 16.6667C15.4202 15.8692 15.2329 15.0825 14.8705 14.3722C14.5081 13.6618 13.981 13.0485 13.3333 12.5833"
        stroke="currentColor"
        strokeWidth="1.33333"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

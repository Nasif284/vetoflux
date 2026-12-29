import type { IIconProps } from "./alert.tsx";

// Drawn for 22 px (page icon tiles); IconLock is drawn for 12 px and looks heavy when scaled up.
export function IconLockLarge({ size = 22, className }: IIconProps) {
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
        d="M6.41659 10.083H15.5833C16.5958 10.083 17.4166 10.9038 17.4166 11.9163V16.4997C17.4166 17.5122 16.5958 18.333 15.5833 18.333H6.41659C5.40406 18.333 4.58325 17.5122 4.58325 16.4997V11.9163C4.58325 10.9038 5.40406 10.083 6.41659 10.083Z"
        stroke="currentColor"
        strokeWidth="1.33333"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M7.33325 10.0837V7.33366C7.33325 6.3612 7.71956 5.42857 8.40719 4.74093C9.09483 4.0533 10.0275 3.66699 10.9999 3.66699C11.9724 3.66699 12.905 4.0533 13.5926 4.74093C14.2803 5.42857 14.6666 6.3612 14.6666 7.33366V10.0837"
        stroke="currentColor"
        strokeWidth="1.33333"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

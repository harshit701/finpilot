interface LogoMarkProps {
  size: number;
  /** Light tile on a dark background (hero headers). */
  reversed?: boolean;
}

export function LogoMark({ size, reversed = false }: LogoMarkProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" role="img" aria-label="FinPilot logo mark">
      <rect width="100" height="100" rx="24" fill={reversed ? '#F4EFE3' : '#16233F'} />
      <path d="M78 24 22 46 42 58Z" fill={reversed ? '#16233F' : '#F4EFE3'} />
      <path d="M78 24 42 58 58 66Z" fill={reversed ? '#3B4A6B' : '#D9D2BE'} />
      <path d="M42 58 58 66 50 80Z" fill="#D9A441" />
    </svg>
  );
}

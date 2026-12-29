"use client";

export function MHostLogoMark({ size = 34, className = "" }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 42 42"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      <path d="M5 31L13.5 10L21 22.5L12.5 31H5Z" fill="#0d9488" />
      <path d="M21 22.5L28.5 10L37 31H29.5L21 22.5Z" fill="#0f766e" />
      <path d="M13.5 10L21 22.5L28.5 10L21 15.5L13.5 10Z" fill="#5eead4" />
    </svg>
  );
}

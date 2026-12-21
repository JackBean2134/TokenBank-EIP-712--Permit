import { useId } from 'react';

export function LogoMark({ size = 38 }: { size?: number }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true" className="logo-mark">
      <defs>
        <linearGradient id={`${id}-a`} x1="8" y1="6" x2="40" y2="42" gradientUnits="userSpaceOnUse">
          <stop stopColor="#163d2b" />
          <stop offset="0.55" stopColor="#2f7d4d" />
          <stop offset="1" stopColor="#c8f36b" />
        </linearGradient>
        <linearGradient id={`${id}-b`} x1="16" y1="14" x2="34" y2="36" gradientUnits="userSpaceOnUse">
          <stop stopColor="#ecffd0" />
          <stop offset="1" stopColor="#c8f36b" />
        </linearGradient>
      </defs>
      <path d="M24 2.5 42.2 13v22L24 45.5 5.8 35V13L24 2.5Z" fill={`url(#${id}-a)`} />
      <path d="M15.5 14.5h9.2c7.2 0 11.6 3.9 11.6 9.6 0 5.6-4.4 9.4-11.6 9.4h-9.2V14.5Zm6.4 5.2v8.6h2.7c3.2 0 5-1.6 5-4.3s-1.8-4.3-5-4.3h-2.7Z" fill={`url(#${id}-b)`} />
      <path d="M24 37.5 36.5 30v5.6L24 42.9 11.5 35.6V30L24 37.5Z" fill="#0f2a1e" opacity="0.35" />
      <circle cx="37.5" cy="11.5" r="4.2" fill="#c8f36b" />
    </svg>
  );
}
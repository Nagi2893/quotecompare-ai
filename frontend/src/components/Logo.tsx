import React from 'react';

export const Logo: React.FC<{ size?: number; dark?: boolean; showText?: boolean }> = ({
  size = 30,
  dark = false,
  showText = true,
}) => (
  <div className="inline-flex items-center gap-2.5 select-none">
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-label="QuoteCompare AI logo"
      className="shrink-0"
    >
      <rect width="36" height="36" rx="8" fill="#0F172A" />
      <rect x="8" y="9" width="8.5" height="18" rx="2" fill="#FFFFFF" />
      <path d="M19.5 14L28 9V27H19.5V14Z" fill="#2563EB" />
      <rect x="10.2" y="13" width="4" height="2" rx="1" fill="#0F172A" />
      <rect x="10.2" y="17.5" width="4" height="2" rx="1" fill="#0F172A" />
      <circle cx="23.8" cy="21.5" r="1.8" fill="#DBEAFE" />
    </svg>
    {showText && (
      <span className={`font-semibold tracking-tight text-[15px] ${dark ? 'text-white' : 'text-slate-900'}`}>
        QuoteCompare <span className="text-brand-600 font-bold">AI</span>
      </span>
    )}
  </div>
);

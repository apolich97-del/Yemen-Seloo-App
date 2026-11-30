import React from 'react';
import { useSeloo } from '../context/SelooContext';
import { BrandLogo } from './BrandLogo';

interface BrandHeaderProps {
  title: string;
  subtitle?: string;
  badgeText?: string;
  leftSlot?: React.ReactNode;
  className?: string;
}

export const BrandHeader: React.FC<BrandHeaderProps> = ({
  title,
  subtitle,
  badgeText,
  leftSlot,
  className = '',
}) => {
  const { theme } = useSeloo();
  const isDark = theme === 'dark';

  return (
    <div
      className={`relative overflow-hidden rounded-2xl border-2 border-[#D4AF37]/85 bg-gradient-to-l from-[#7C3AED] via-[#6D28D9] to-[#5B21B6] p-4 text-white shadow-md shadow-[#7C3AED]/20 dark:border-[#FBBF24]/70 dark:from-[#36169E] dark:via-[#25116E] dark:to-[#170A46] dark:shadow-[0_10px_30px_rgba(91,46,255,0.28)] ${className}`}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -left-8 -top-8 h-24 w-24 rounded-full bg-[#FBBF24]/15 blur-2xl"
      />
      <div className="relative flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <div
            className={`shrink-0 rounded-xl transition ${
              isDark
                ? 'ring-2 ring-[#FBBF24]/75 shadow-[0_0_24px_rgba(167,139,250,0.65)]'
                : 'ring-2 ring-[#FDE68A]/80 shadow-md shadow-black/15'
            }`}
          >
            <BrandLogo className="h-12 w-12" roundedClass="rounded-xl" />
          </div>
          <div className="min-w-0 flex-1 text-right">
            <h2 className="truncate text-base font-black text-white">{title}</h2>
            {subtitle && (
              <p className="mt-0.5 truncate text-xs font-medium text-white/85">
                {subtitle}
              </p>
            )}
          </div>
        </div>

        {(badgeText || leftSlot) && (
          <div className="flex shrink-0 items-center gap-2">
            {badgeText && (
              <span className="rounded-xl border border-[#FDE68A]/50 bg-white/15 px-2.5 py-1 text-[11px] font-extrabold text-[#FEF3C7] backdrop-blur-xs">
                {badgeText}
              </span>
            )}
            {leftSlot}
          </div>
        )}
      </div>
    </div>
  );
};

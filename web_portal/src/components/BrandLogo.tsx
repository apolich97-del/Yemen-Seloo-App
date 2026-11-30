import React from 'react';
import { useSeloo } from '../context/SelooContext';
import type { AppTheme } from '../types/seloo';

export const LIGHT_LOGO_SRC = '/assets/images/logo.png';
export const DARK_LOGO_SRC = '/assets/aistudio/_Apolich99_20261117_034549_cef22c70.jpg';

interface BrandLogoProps {
  className?: string;
  forceTheme?: AppTheme;
  roundedClass?: string;
  alt?: string;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  className = 'h-8 w-8',
  forceTheme,
  roundedClass = 'rounded-xl',
  alt = 'يمن سيلو',
}) => {
  const { theme } = useSeloo();
  const activeTheme = forceTheme ?? theme;
  const isDark = activeTheme === 'dark';

  return (
    <div
      className={`flex shrink-0 items-center justify-center overflow-hidden ${roundedClass} ${
        isDark
          ? 'border border-[#5B2EFF]/50 bg-[#1B0D6B] shadow-sm shadow-[#5B2EFF]/30'
          : 'bg-white p-0.5'
      } ${className}`}
    >
      <img
        src={isDark ? DARK_LOGO_SRC : LIGHT_LOGO_SRC}
        alt={alt}
        className={`h-full w-full ${isDark ? 'object-cover' : 'object-contain'}`}
      />
    </div>
  );
};

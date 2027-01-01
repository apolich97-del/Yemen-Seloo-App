import React, { useEffect, useState } from 'react';
import type { AppTheme } from '../types/seloo';

export const LIGHT_LOGO_SRC = '/assets/images/logo.png';
export const DARK_LOGO_SRC = '/assets/aistudio/_Apolich99_20261117_034549_cef22c70.jpg';

interface BrandLogoProps {
  className?: string;
  forceTheme?: AppTheme;
  roundedClass?: string;
  alt?: string;
}

function readDocumentDark(): boolean {
  if (typeof document === 'undefined') return false;
  return document.documentElement.classList.contains('dark');
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  className = 'h-8 w-8',
  forceTheme,
  roundedClass = 'rounded-xl',
  alt = 'يمن سيلو',
}) => {
  const [docDark, setDocDark] = useState<boolean>(readDocumentDark);

  useEffect(() => {
    if (forceTheme || typeof document === 'undefined' || typeof MutationObserver === 'undefined') {
      return;
    }
    const el = document.documentElement;
    setDocDark(el.classList.contains('dark'));
    const observer = new MutationObserver(() => {
      setDocDark(el.classList.contains('dark'));
    });
    observer.observe(el, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, [forceTheme]);

  const isDark = forceTheme ? forceTheme === 'dark' : docDark;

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

import React from 'react';
import { ArrowRight, ShieldCheck } from 'lucide-react';
import { YEMEN_SELOO_FULL_POLICY_TEXT } from '../config/selooPolicies';
import { T } from '../config/themeTokens';
import { BrandLogo } from './BrandLogo';

interface PoliciesScreenProps {
  onBack: () => void;
}

export const PoliciesScreen: React.FC<PoliciesScreenProps> = ({ onBack }) => {
  const blocks = YEMEN_SELOO_FULL_POLICY_TEXT.split('\n\n').map((b) => b.trim()).filter(Boolean);

  return (
    <div dir="rtl" className={`min-h-screen pb-14 ${T.bgPage}`}>
      <header className={`sticky top-0 z-20 flex items-center justify-between px-4 py-3 ${T.subHeader}`}>
        <button
          type="button"
          onClick={onBack}
          aria-label="رجوع"
          className="rounded-xl p-2 text-t-ink hover:bg-t-surface-muted"
        >
          <ArrowRight className="h-5 w-5" />
        </button>
        <div className="flex items-center gap-2">
          <BrandLogo className="h-7 w-7" roundedClass="rounded-lg" />
          <span className="text-base font-extrabold text-t-ink">سياسة يمن سيلو وميثاقها</span>
        </div>
        <span className="w-9" />
      </header>

      <main className="mx-auto max-w-2xl space-y-3.5 px-4 pt-5">
        {blocks.map((block, index) => {
          const lines = block.split('\n');
          const isHeader = index === 0;
          const isCharter = block.startsWith('ميثاق يمن سيلو');

          if (isHeader) {
            return (
              <div
                key={index}
                className="rounded-2xl bg-gradient-to-l from-[#7C3AED] to-[#5B21B6] p-5 text-white shadow-sm"
              >
                <div className="mb-2 flex items-center gap-2">
                  <ShieldCheck className="h-5 w-5" />
                  <h1 className="text-base font-black">{lines[0]}</h1>
                </div>
                <p className="whitespace-pre-line text-xs leading-relaxed text-white/90">
                  {lines.slice(1).join('\n')}
                </p>
              </div>
            );
          }

          return (
            <section
              key={index}
              className={`rounded-2xl border p-4 ${
                isCharter
                  ? 'border-[#7C3AED]/40 bg-[#FAF7FF] dark:border-[#6D47FF]/60 dark:bg-[#221947]'
                  : 'border-gray-200 bg-white dark:border-[#2D2354] dark:bg-[#1B1536]'
              }`}
            >
              <h2 className="mb-1.5 text-sm font-black text-[#7C3AED] dark:text-[#A78BFA]">
                {lines[0]}
              </h2>
              <p className="whitespace-pre-line text-xs leading-7 text-[#1B1F1D] dark:text-[#F5F3FF]">
                {lines.slice(1).join('\n')}
              </p>
            </section>
          );
        })}
      </main>
    </div>
  );
};

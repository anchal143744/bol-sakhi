import React from 'react';
import { LucideIcon } from 'lucide-react';

export type MetricTone = 'positive' | 'warning' | 'danger' | 'forest' | 'neutral';

interface MetricTileProps {
  label: string;
  value: string;
  subtext?: React.ReactNode;
  footnote?: React.ReactNode;
  icon?: LucideIcon;
  tone?: MetricTone;
  featured?: boolean;
  onClick?: () => void;
  actionLabel?: string;
}

const VALUE_COLOR: Record<MetricTone, string> = {
  positive: 'text-[#173F35]',
  warning: 'text-[#92400E]',
  danger: 'text-[#B91C1C]',
  forest: 'text-[#173F35]',
  neutral: 'text-[#202824]',
};

const ICON_WRAP_STYLES: Record<MetricTone, string> = {
  positive: 'bg-[#DCE7DF] text-[#173F35]',
  warning: 'bg-[#FEF3C7] text-[#92400E]',
  danger: 'bg-[#FEE2E2] text-[#B91C1C]',
  forest: 'bg-[#DCE7DF] text-[#173F35]',
  neutral: 'bg-[#F7F5EF] text-[#525E57]',
};

export const MetricTile: React.FC<MetricTileProps> = ({
  label,
  value,
  subtext,
  footnote,
  icon: Icon,
  tone = 'neutral',
  featured = false,
  onClick,
  actionLabel,
}) => {
  const content = (
    <>
      {featured && (
        <span
          aria-hidden="true"
          className="absolute inset-x-4 sm:inset-x-5 top-0 h-[2px] rounded-full bg-[#B79A62]"
        />
      )}

      <div className="w-full">
        <div className="flex items-start sm:items-center justify-between gap-1.5 sm:gap-2 text-xs font-medium text-[#525E57]">
          <span className="min-w-0 leading-snug sm:tracking-wide">{label}</span>
          {Icon && (
            <span
              className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${ICON_WRAP_STYLES[tone]}`}
              aria-hidden="true"
            >
              <Icon className="w-4 h-4" />
            </span>
          )}
        </div>

        <p
          className={`mt-2 sm:mt-2.5 font-mono-num text-[22px] sm:text-[28px] leading-tight font-semibold tracking-tight break-words ${VALUE_COLOR[tone]}`}
        >
          {value}
        </p>
      </div>

      {(subtext || footnote || actionLabel) && (
        <div className="w-full mt-1.5">
          {subtext && <div className="text-xs text-[#434E48] leading-snug">{subtext}</div>}

          {footnote && <div className="mt-1 text-xs text-[#525E57] leading-snug">{footnote}</div>}

          {actionLabel && (
            <p className="mt-2.5 text-xs font-semibold text-[#173F35] inline-flex items-center gap-1">
              <span>{actionLabel}</span>
            </p>
          )}
        </div>
      )}
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="relative w-full card-luxury hover:border-[#B79A62]/70 hover:bg-[#F7F5EF]/35 rounded-2xl p-3.5 sm:p-5 text-left transition-ui cursor-pointer flex flex-col justify-between min-h-[44px]"
      >
        {content}
      </button>
    );
  }

  return (
    <div className="relative card-luxury rounded-2xl p-3.5 sm:p-5 flex flex-col justify-between">
      {content}
    </div>
  );
};

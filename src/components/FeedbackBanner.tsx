import React from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';

export type BannerTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info';

interface FeedbackBannerProps {
  tone?: BannerTone;
  role?: 'status' | 'alert';
  title?: string;
  message: React.ReactNode;
  actions?: React.ReactNode;
  onDismiss?: () => void;
  dismissLabel?: string;
}

const CONTAINER_STYLES: Record<BannerTone, string> = {
  neutral: 'bg-[#F0EDE4] border-[#E7E1D6] text-[#202824]',
  info: 'bg-white border-[#E7E1D6] text-[#202824]',
  success: 'bg-[#DCE7DF]/60 border-[#B7D0BE] text-[#173F35]',
  warning: 'bg-[#FFFBEB] border-[#E5C97B] text-[#5C4415]',
  danger: 'bg-[#FEF2F2] border-[#FECACA] text-[#7F1D1D]',
};

const ICON_STYLES: Record<BannerTone, string> = {
  neutral: 'text-[#525E57]',
  info: 'text-[#173F35]',
  success: 'text-[#173F35]',
  warning: 'text-[#92400E]',
  danger: 'text-[#B91C1C]',
};

export const FeedbackBanner: React.FC<FeedbackBannerProps> = ({
  tone = 'neutral',
  role = 'status',
  title,
  message,
  actions,
  onDismiss,
  dismissLabel = 'Dismiss message',
}) => {
  const Icon =
    tone === 'danger'
      ? AlertCircle
      : tone === 'warning'
      ? AlertTriangle
      : tone === 'success'
      ? CheckCircle2
      : Info;

  return (
    <div
      role={role}
      className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-2xl border text-xs sm:text-sm shadow-2xs ${CONTAINER_STYLES[tone]}`}
    >
      <div className="flex items-start gap-2.5 min-w-0 flex-1">
        <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${ICON_STYLES[tone]}`} aria-hidden="true" />
        <div className="min-w-0 space-y-0.5">
          {title && <p className="font-semibold text-[#202824]">{title}</p>}
          <div className="leading-relaxed">{message}</div>
        </div>
      </div>

      {(actions || onDismiss) && (
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {actions}
          {onDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              aria-label={dismissLabel}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-black/5 transition-ui cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      )}
    </div>
  );
};

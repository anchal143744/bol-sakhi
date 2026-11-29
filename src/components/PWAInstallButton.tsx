import React, { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../utils/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
  className?: string;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  compact = false,
  className = '',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        aria-label="Install Bol Sakhi app"
        className={`min-h-[44px] px-3 sm:px-3.5 py-2 inline-flex items-center gap-1.5 rounded-xl border border-[#B79A62]/60 bg-white hover:bg-[#F7F5EF] text-[#173F35] text-xs sm:text-sm font-medium shadow-2xs whitespace-nowrap shrink-0 transition-ui cursor-pointer ${className}`}
      >
        <Download className="w-4 h-4 text-[#7A5E2B] shrink-0" />
        <span>{compact ? 'Install' : 'Install App'}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          aria-label="Install Bol Sakhi on iPhone or iPad"
          className={`min-h-[44px] px-3 sm:px-3.5 py-2 inline-flex items-center gap-1.5 rounded-xl border border-[#E7E1D6] bg-white hover:bg-[#F7F5EF] text-[#173F35] text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 transition-ui cursor-pointer ${className}`}
        >
          <Smartphone className="w-4 h-4 text-[#7A5E2B] shrink-0" />
          <span>{compact ? 'Install' : 'Add to Home'}</span>
        </button>

        {showIOSGuide && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#202824]/45 backdrop-blur-xs p-4"
          >
            <div className="w-full max-w-sm rounded-2xl bg-white border border-[#E7E1D6] p-5 sm:p-6 shadow-xl space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3
                    id="ios-install-title"
                    className="font-display text-lg font-semibold text-[#202824]"
                  >
                    Install Bol Sakhi on iOS
                  </h3>
                  <p className="text-xs text-[#525E57] mt-0.5">
                    Use offline on your iPhone or iPad home screen
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close install instructions"
                  className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-[#525E57] hover:bg-[#F7F5EF] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <ol className="space-y-2 text-xs sm:text-sm text-[#434E48] list-decimal pl-5">
                <li>
                  Tap the <strong>Share</strong> icon in your Safari toolbar.
                </li>
                <li>
                  Scroll down and tap <strong>Add to Home Screen</strong>.
                </li>
                <li>
                  Tap <strong>Add</strong> to keep Bol Sakhi ready offline.
                </li>
              </ol>

              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full min-h-[44px] rounded-xl bg-[#173F35] hover:bg-[#12332B] text-white text-sm font-medium transition-ui cursor-pointer"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

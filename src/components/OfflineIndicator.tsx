import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../utils/usePWAInstall';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 md:bottom-4 left-4 right-4 sm:right-auto sm:max-w-md z-40 rounded-xl bg-[#FFFBEB] border border-[#E5C97B] px-3.5 py-2.5 shadow-md flex items-start gap-2.5 text-xs text-[#78350F]"
    >
      <WifiOff className="w-4 h-4 text-[#92400E] shrink-0 mt-0.5" aria-hidden="true" />
      <p className="leading-snug">
        <strong>Offline Mode:</strong> Sales, stock &amp; Khata are saved locally in IndexedDB.
        Typed commands work anytime; browser speech needs internet.
      </p>
    </div>
  );
};

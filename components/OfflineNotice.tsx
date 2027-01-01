"use client";

import { useState, useSyncExternalStore } from "react";
import { X } from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";

function subscribe(onChange: () => void) {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

// Offline, the service worker serves stored copies that look exactly like live pages. Say so, because
// kitchen meals and times change.
export default function OfflineNotice() {
  const { lang } = useLanguage();
  const isAr = lang === "ar";
  const online = useSyncExternalStore(subscribe, () => navigator.onLine, () => true);
  const [dismissed, setDismissed] = useState(false);

  // Show it again the next time the connection drops.
  if (online && dismissed) setDismissed(false);

  return (
    // The live region stays in the page so that screen readers announce the text when it appears.
    <div role="status" className="fixed inset-x-3 bottom-3 z-50 flex justify-center pointer-events-none">
      {!online && !dismissed && (
        <div className="pointer-events-auto flex items-center gap-2 max-w-xl rounded-lg border border-ochre-400 bg-ochre-50 ps-4 pe-1 py-1 text-sm text-ink shadow-lg">
          <p className="py-2">
            {isAr
              ? "لا يوجد اتصال. ما تراه نسخة محفوظة، وقد تكون وجبات المطابخ ومواعيدها قد تغيّرت."
              : "You are offline. This is a saved copy, so kitchen meals and times may have changed."}
          </p>
          <button
            type="button"
            onClick={() => setDismissed(true)}
            aria-label={isAr ? "إغلاق التنبيه" : "Dismiss notice"}
            className="shrink-0 inline-flex items-center justify-center w-11 h-11 rounded-md hover:bg-ochre-100"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}

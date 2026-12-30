"use client";

import { useState, useTransition } from "react";
import { useLanguage } from "@/context/LanguageContext";
import { redirectIfSignedOut } from "@/lib/clientSession";
import { confirmAction } from "@/lib/confirmAction";
import { cancelMyAppointmentAction } from "@/app/actions/appointmentActions";

export default function CancelButton({ appointmentId, label, errorText }: { appointmentId: number; label: string; errorText: string }) {
  const [failed, setFailed] = useState(false);
  const [pending, startTransition] = useTransition();
  const { lang } = useLanguage();

  return (
    <div>
      <button
        type="button"
        className="text-link text-sm min-h-11"
        disabled={pending}
        onClick={async () => {
          setFailed(false);
          const sure = await confirmAction(lang === "ar"
            ? { title: "إلغاء طلب الموعد؟", confirm: "ألغِ الطلب", cancel: "تراجع" }
            : { title: "Cancel this appointment request?", confirm: "Cancel it", cancel: "Keep it" });
          if (!sure) return;
          startTransition(async () => {
            const result = await cancelMyAppointmentAction(appointmentId).catch(() => ({ success: false }));
            if (result.success) return;
            setFailed(true);
            await redirectIfSignedOut(lang);
          });
        }}
      >
        {label}
      </button>
      {failed && <p role="alert" className="text-sm text-clay-700">{errorText}</p>}
    </div>
  );
}

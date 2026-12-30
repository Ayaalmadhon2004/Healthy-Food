"use client";

import { useState, useTransition } from "react";
import { updateAppointmentStatusAction } from "@/app/actions/appointmentActions";
import { useLanguage } from "@/context/LanguageContext";
import { redirectIfSignedOut } from "@/lib/clientSession";
import { confirmAction } from "@/lib/confirmAction";
import { nextStatuses, type AppointmentStatus } from "@/lib/appointments";

export default function AppointmentStatusSelect({
  appointmentId,
  status,
  options,
  notYet,
  labels,
  ariaLabel,
  errorText,
}: {
  appointmentId: number;
  status: AppointmentStatus;
  // Statuses the doctor may move to from the current one (the current one is always shown).
  options: AppointmentStatus[];
  // Statuses that are not open for this visit yet (its day has not come).
  notYet: AppointmentStatus[];
  labels: Record<AppointmentStatus, string>;
  ariaLabel: string;
  errorText: string;
}) {
  const [value, setValue] = useState<AppointmentStatus>(status);
  const [failed, setFailed] = useState(false);
  const [pending, startTransition] = useTransition();
  const [allowed, setAllowed] = useState<AppointmentStatus[]>(options);

  const { lang } = useLanguage();

  const change = async (next: AppointmentStatus) => {
    // One change of the select, and a cancellation cannot be taken back.
    if (next === "CANCELLED") {
      const sure = await confirmAction(lang === "ar"
        ? { title: "إلغاء هذا الموعد؟", confirm: "ألغِ الموعد", cancel: "تراجع" }
        : { title: "Cancel this appointment?", confirm: "Cancel it", cancel: "Keep it" });
      if (!sure) return;
    }
    const previous = value;
    const previousAllowed = allowed;
    setValue(next);
    setFailed(false);
    startTransition(async () => {
      const result = await updateAppointmentStatusAction(appointmentId, next).catch(() => ({ success: false }));
      if (result.success) {
        setAllowed(nextStatuses(next));
      } else {
        setValue(previous);
        setAllowed(previousAllowed);
        setFailed(true);
        await redirectIfSignedOut(lang);
      }
    });
  };

  const choices = [value, ...allowed.filter((s) => s !== value && !notYet.includes(s))];

  return (
    <div>
      <select
        className="field min-h-11 py-1 text-sm"
        aria-label={ariaLabel}
        value={value}
        disabled={pending || allowed.length === 0}
        onChange={(e) => void change(e.target.value as AppointmentStatus)}
      >
        {choices.map((s) => (
          <option key={s} value={s}>{labels[s]}</option>
        ))}
      </select>
      {failed && <p role="alert" className="mt-1 text-sm text-clay-700">{errorText}</p>}
    </div>
  );
}

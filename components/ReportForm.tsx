"use client";

import { submitAreaReportAction } from "@/app/actions/reportActions";
import { useState, type FormEvent } from "react";
import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useLanguage } from "@/context/LanguageContext";

export default function ReportForm({ userId, isAr }: { userId: string; isAr: boolean }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const router = useRouter();
  const { path } = useLanguage();

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); 
    setLoading(true);

    setError("");
    const formData = new FormData(e.currentTarget);
    const failed = isAr ? "فشل الإرسال، يرجى المحاولة لاحقاً" : "Submission failed, try again";

    try {
      // Navigate only when the report was really saved.
      const result = await submitAreaReportAction(formData);
      if ("success" in result) {
        router.push(path("/dashboard?success=true"));
        router.refresh();
        return;
      }
      setError(result.error);
    } catch (err) {
      console.error("Submission failed:", err);
      setError(failed);
    }
    setLoading(false);
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-5">
      <input type="hidden" name="userId" value={userId} />

      <div>
        <label htmlFor="report-area-name" className="label">
          {isAr ? "اسم المنطقة أو الحي" : "Area or neighbourhood"}
        </label>
        <input
          id="report-area-name"
          name="areaName"
          required
          maxLength={200}
          className="field"
        />
      </div>

      <div>
        <label htmlFor="report-description" className="label">
          {isAr ? "ما الذي ينقصهم؟" : "What is missing there?"}
        </label>
        <textarea
          id="report-description"
          name="description"
          required
          maxLength={2000}
          className="field h-40 resize-none"
        />
        <p className="mt-1.5 text-sm text-ink-mute">
          {isAr ? "كم عائلة تقريباً؟ ومنذ متى لم يصلهم طعام؟" : "Roughly how many families, and how long since food last arrived?"}
        </p>
      </div>

      {error && <p role="alert" className="text-brick-700 font-medium">{error}</p>}

      <button
        type="submit"
        disabled={loading}
        className="btn btn-primary self-start !px-6 !py-3"
      >
        {loading ? (
          <>
            <Loader2 className="animate-spin" size={18} />
            <span>{isAr ? "جاري الإرسال..." : "Sending..."}</span>
          </>
        ) : (
          <span>{isAr ? "أرسل البلاغ" : "Send report"}</span>
        )}
      </button>
    </form>
  );
}

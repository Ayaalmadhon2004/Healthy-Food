"use client";

import { useState, type InputHTMLAttributes } from "react";
import { Eye, EyeOff } from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";

// A password field with a show/hide button, for people typing on small phone keyboards.
export default function PasswordInput({ className = "field", ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, "type">) {
  const { lang } = useLanguage();
  const [visible, setVisible] = useState(false);
  const label = visible
    ? (lang === "ar" ? "إخفاء كلمة المرور" : "Hide password")
    : (lang === "ar" ? "إظهار كلمة المرور" : "Show password");

  return (
    // Always left-to-right, like the password itself, so the button sits after the text in both languages.
    <div className="relative" dir="ltr">
      <input {...props} type={visible ? "text" : "password"} autoCapitalize="none" spellCheck={false} className={`${className} !pr-12`} />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        aria-label={label}
        title={label}
        aria-pressed={visible}
        className="absolute inset-y-0 right-0 w-11 flex items-center justify-center text-ink-mute hover:text-ink"
      >
        {visible ? <EyeOff size={18} strokeWidth={1.75} aria-hidden="true" /> : <Eye size={18} strokeWidth={1.75} aria-hidden="true" />}
      </button>
    </div>
  );
}

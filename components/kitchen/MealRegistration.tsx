"use client";

import { useState, useEffect, useMemo } from "react";
import Link from "@/components/LocaleLink";
import { arabicCount, MEAL_NOUN } from "@/lib/countLabel";
import { withNext } from "@/lib/nextPath";
import { Check } from "lucide-react";
import { reserveMealAction } from "@/app/actions/mealActions";
import { useUserData } from "@/hooks/useUserData";

interface MealRegistrationProps {
    kitchenId: number | string;
    initialCount?: number;
    capacity?: number;
    lang?: string;
    reserved: boolean;
    onReserved: (quantity: number) => void;
    // Resolves to the number of meals given back, or null when the cancellation failed.
    onCancel: () => Promise<number | null>;
}

export default function MealRegistration({ kitchenId, initialCount = 0, capacity = 500, lang = "ar", reserved, onReserved, onCancel }: MealRegistrationProps) {
    const { user, hint, loading: userLoading } = useUserData();
    const [loading, setLoading] = useState(false);
    const [status, setStatus] = useState<"success" | "error" | null>(null);
    const [message, setMessage] = useState("");
    const [needsSignIn, setNeedsSignIn] = useState(false);
    // What this card knows before the page is refreshed; dropped as soon as the server's count changes.
    const [local, setLocal] = useState<{ base: number; count: number } | null>(null);
    const [quantity, setQuantity] = useState(1);
    const serverCount = Number(initialCount) || 0;
    const currentCount = local && local.base === serverCount ? local.count : serverCount;

    useEffect(() => {
        if (message) {
            const timer = setTimeout(() => {
                setMessage("");
                setStatus(null);
            }, 8000);
            return () => clearTimeout(timer);
        }
    }, [message]);

    const t = useMemo(() => {
        const translations = {
            ar: {
                title: "وجبة الغد",
                subtitle: "احجز مسبقاً",
                remaining: "المتبقي:",
                familySize: "عدد أفراد الأسرة:",
                description: "الحجز المسبق يساعد المطبخ على توزيع الوجبات بعدل، ولا يضيع منها شيء.",
                reserveBtn: "احجز الآن",
                loading: "جارٍ الحجز...",
                full: "اكتمل العدد لغد",
                signInNeeded: "لحجز وجبة تحتاج إلى تسجيل الدخول.",
                signIn: "سجّل الدخول",
                signUp: "أنشئ حساباً",
                cancel: "إلغاء الحجز",
                cancelled: "تم إلغاء الحجز بنجاح",
                cancelFailed: "تعذّر إلغاء الحجز. حاول مرة أخرى.",
                fewer: "إنقاص عدد الأفراد",
                more: "زيادة عدد الأفراد",
                errorDefault: "حدث خطأ غير متوقع",
                success: "تم حجز الوجبات بنجاح",
                errors: {
                    LOGIN_REQUIRED: "يرجى تسجيل الدخول أولاً.",
                    INVALID_QUANTITY: "يجب اختيار وجبة واحدة على الأقل.",
                    KITCHEN_NOT_FOUND: "المطبخ غير موجود.",
                    ALREADY_RESERVED: "لقد قمت بالحجز مسبقاً لهذا المطبخ للغد.",
                    NOT_ENOUGH_LEFT: (n: number) => (n === 0 ? "عذراً، اكتمل العدد لغد." : `عذراً، المتبقي فقط: ${arabicCount(n, MEAL_NOUN)}.`),
                    BUSY: "الطلبات كثيرة حالياً، حاول مرة أخرى."
                }
            },
            en: {
                title: "Tomorrow's meal",
                subtitle: "Reserve ahead",
                remaining: "Remaining:",
                familySize: "Family members:",
                description: "Reserving ahead lets the kitchen share meals fairly, and nothing goes to waste.",
                reserveBtn: "Reserve now",
                loading: "Reserving...",
                full: "Fully booked for tomorrow",
                signInNeeded: "You need to sign in to reserve a meal.",
                signIn: "Sign in",
                signUp: "Create an account",
                cancel: "Cancel reservation",
                cancelled: "Reservation cancelled",
                cancelFailed: "Could not cancel the reservation. Try again.",
                fewer: "Fewer family members",
                more: "More family members",
                errorDefault: "An unexpected error occurred",
                success: "Reservation successful",
                errors: {
                    LOGIN_REQUIRED: "Please log in first.",
                    INVALID_QUANTITY: "Please choose at least one meal.",
                    KITCHEN_NOT_FOUND: "Kitchen not found.",
                    ALREADY_RESERVED: "You have already reserved at this kitchen for tomorrow.",
                    NOT_ENOUGH_LEFT: (n: number) => (n === 0 ? "Sorry, fully booked for tomorrow." : `Sorry, only ${n} ${n === 1 ? "meal" : "meals"} left.`),
                    BUSY: "Many requests right now, please try again."
                }
            }
        };
        return translations[lang as keyof typeof translations] || translations.ar;
    }, [lang]);

    const isAr = lang === "ar";
    const limit = Math.max(Number(capacity) || 500, 1);
    const remaining = Math.max(limit - currentCount, 0);
    const percentage = Math.min((currentCount / limit) * 100, 100);
    const full = remaining === 0;
    const remainingText = `${t.remaining} ${isAr ? arabicCount(remaining, MEAL_NOUN) : `${remaining} ${remaining === 1 ? "meal" : "meals"}`}`;

    const show = (kind: "success" | "error", text: string) => {
        setStatus(kind);
        setMessage(text);
    };

    const handleReserve = async () => {
        setMessage("");
        setStatus(null);
        // Known to be signed out: say so without a round trip.
        if (!user && !hint && !userLoading) return setNeedsSignIn(true);
        setNeedsSignIn(false);
        setLoading(true);

        try {
            const result = await reserveMealAction(user?.id, kitchenId, quantity);

            if ("success" in result) {
                onReserved(quantity);
                setLocal({ base: serverCount, count: currentCount + quantity });
                show("success", t.success);
            } else if (result.error === "LOGIN_REQUIRED") {
                setNeedsSignIn(true);
            } else {
                if (result.error === "NOT_ENOUGH_LEFT") setLocal({ base: serverCount, count: limit - (result.remaining ?? 0) });
                if (result.error === "ALREADY_RESERVED") onReserved(quantity);
                const known: string | ((remaining: number) => string) | undefined =
                    (t.errors as Record<string, string | ((remaining: number) => string)>)[result.error];
                show("error", typeof known === "function" ? known(result.remaining ?? 0) : known || t.errorDefault);
            }
        } catch {
            show("error", t.errorDefault);
        } finally {
            setLoading(false);
        }
    };

    const handleCancel = async () => {
        setLoading(true);
        setMessage("");
        const returned = await onCancel();
        if (returned === null) {
            show("error", t.cancelFailed);
        } else {
            setLocal({ base: serverCount, count: Math.max(0, currentCount - returned) });
            show("success", t.cancelled);
        }
        setLoading(false);
    };

    return (
        <div
            className="flex flex-col gap-4 w-full"
            dir={isAr ? 'rtl' : 'ltr'}
        >
            <div className="flex justify-between items-baseline gap-3">
                <div className="flex flex-col">
                    <h3 className="font-semibold text-lg text-ink">
                        {t.title}
                    </h3>
                    <span className="text-xs text-ink-mute">
                        {t.subtitle}
                    </span>
                </div>
                <span className={`text-sm font-medium ${remaining === 0 ? 'text-brick-700' : 'text-olive-800'}`}>
                    {remainingText}
                </span>
            </div>

            {/* Progress bar */}
            <div
                className="w-full bg-paper-deep h-2 rounded-sm overflow-hidden"
                role="progressbar"
                aria-label={`${t.title}: ${remainingText}`}
                aria-valuemin={0}
                aria-valuemax={limit}
                aria-valuenow={Math.min(currentCount, limit)}
            >
                <div
                    className={`h-full transition-[width] duration-500 ease-out ${
                        percentage > 90 ? 'bg-brick-600' : 'bg-olive-600'
                    }`}
                    style={{ width: `${percentage}%` }}
                />
            </div>

            <div className="flex items-center justify-between py-3 border-y border-line">
                <span className="text-sm font-medium text-ink">{t.familySize}</span>
                <div className="flex items-center gap-3">
                    <button
                        onClick={() => setQuantity(prev => Math.max(1, prev - 1))}
                        type="button"
                        aria-label={t.fewer}
                        className="w-11 h-11 rounded-md bg-white border border-line-strong flex items-center justify-center text-lg hover:bg-paper-deep transition-colors"
                    >
                        -
                    </button>
                    <span aria-live="polite" className="text-lg font-semibold text-ink min-w-[1.5rem] text-center tabular-nums">
                        {quantity}
                    </span>
                    <button
                        onClick={() => setQuantity(prev => Math.min(10, prev + 1))} // حد أقصى 10 أفراد
                        type="button"
                        aria-label={t.more}
                        className="w-11 h-11 rounded-md bg-white border border-line-strong flex items-center justify-center text-lg hover:bg-paper-deep transition-colors"
                    >
                        +
                    </button>
                </div>
            </div>

            <p className="text-ink-mute text-[0.8125rem] leading-relaxed">
                {t.description}
            </p>

            {message && (
                <div role="status" className={`settle flex items-center gap-2 px-3 py-2.5 rounded-md text-sm font-medium border ${
                    status === "success"
                        ? "bg-olive-50 text-olive-900 border-olive-200"
                        : "bg-brick-50 text-brick-800 border-brick-200"
                }`}>
                    {status === "success" && <Check size={16} strokeWidth={2.25} className="tick-in shrink-0" aria-hidden="true" />}
                    {message}
                </div>
            )}

            {needsSignIn && !user && (
                <div role="alert" className="px-3 py-2.5 rounded-md text-sm border bg-brick-50 text-brick-800 border-brick-200">
                    <p className="font-medium">{t.signInNeeded}</p>
                    <p className="flex flex-wrap gap-x-5">
                        <Link href={withNext("/login", "/gaza-kitchen")} className="text-link inline-flex items-center min-h-11">{t.signIn}</Link>
                        <Link href="/signup" className="text-link inline-flex items-center min-h-11">{t.signUp}</Link>
                    </p>
                </div>
            )}

            {reserved ? (
                <button
                    type="button"
                    onClick={handleCancel}
                    disabled={loading}
                    className="btn btn-quiet w-full !text-brick-700 !border-brick-300"
                >
                    {loading ? "..." : t.cancel}
                </button>
            ) : (
                <button
                    type="button"
                    onClick={handleReserve}
                    disabled={loading || full}
                    className="btn btn-primary w-full"
                >
                    {loading ? t.loading : full ? t.full : t.reserveBtn}
                </button>
            )}
        </div>
    );
}

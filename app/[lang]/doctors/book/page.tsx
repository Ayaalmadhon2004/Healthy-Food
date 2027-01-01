import type { Metadata } from "next";
import Link from "@/components/LocaleLink";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { routeLang, localePath, type LangParams } from "@/lib/i18n-routing";
import { getReservationTargetDate } from "@/lib/dates";
import { MAX_DAYS_AHEAD, MAX_NOTE_LENGTH, availableWeekdays } from "@/lib/appointments";
import { parseId } from "@/lib/data";
import { getServerMessages } from "@/lib/i18n";
import { localizedMetadata, NO_INDEX } from "@/lib/seo";
import { asLocalized } from "@/lib/types";
import BookingForm from "./BookingForm";

export async function generateMetadata({ params }: LangParams): Promise<Metadata> {
  return localizedMetadata(
    await routeLang(params),
    "/doctors/book",
    {
      ar: { title: "طلب موعد", description: "اطلب موعداً عند طبيب." },
      en: { title: "Request an appointment", description: "Ask a doctor for a visit." },
    },
    NO_INDEX,
  );
}

const COPY = {
  ar: {
    title: "طلب موعد",
    with: "مع",
    back: "العودة إلى الأطباء",
    hours: "أيام الدوام:",
    call: "اتصل:",
    privacy: "سيرى الطبيب اسمك ورقم هاتفك وملاحظتك، ولا شيء غير ذلك.",
    privacyNoPhone: "سيرى الطبيب اسمك وملاحظتك فقط. لا يوجد رقم هاتف في حسابك، فإن أردت أن يتصل بك فاكتب رقمك في الملاحظة.",
    labels: {
      date: "اليوم المناسب لك",
      note: "ملاحظة للطبيب (اختياري)",
      noteHint: "اكتب باختصار سبب الزيارة. لا تضع هنا معلومات لا تريد أن يراها إلا الطبيب.",
      submit: "أرسل الطلب",
      sending: "جارٍ الإرسال...",
      sentTitle: "وصل طلبك",
      sentBody: "سيراجع الطبيب طلبك ويؤكد الموعد. تجد حالة الطلب في صفحة مواعيدك.",
      viewMine: "مواعيدي",
    },
  },
  en: {
    title: "Request an appointment",
    with: "with",
    back: "Back to doctors",
    hours: "Available:",
    call: "Call",
    privacy: "The doctor will see your name, your phone number and your note, nothing else.",
    privacyNoPhone: "The doctor will see only your name and your note. Your account has no phone number, so write yours in the note if you want a call.",
    labels: {
      date: "Day that suits you",
      note: "Note for the doctor (optional)",
      noteHint: "Say briefly why you want to visit. Do not write anything here you only want a doctor to see elsewhere.",
      submit: "Send request",
      sending: "Sending...",
      sentTitle: "Your request was sent",
      sentBody: "The doctor will look at it and confirm the day. You can follow its status on your appointments page.",
      viewMine: "My appointments",
    },
  },
};

// Reads the session cookie, so it is always rendered per request.
export const dynamic = "force-dynamic";

export default async function BookPage({ params: routeParams, searchParams }: LangParams & { searchParams: Promise<{ doctor?: string }> }) {
  const [lang, sessionUser, params] = await Promise.all([routeLang(routeParams), getSessionUser(), searchParams]);
  if (!sessionUser) redirect(localePath(lang, "/login"));

  const doctorId = parseId(String(params.doctor ?? ""));
  if (doctorId === null) notFound();
  const doctor = await prisma.doctor.findUnique({
    where: { id: doctorId },
    select: { id: true, name: true, specialty: true, availability: true, userId: true, phone: true },
  });
  if (!doctor) notFound();

  const t = COPY[lang];
  const earliest = getReservationTargetDate();
  const latest = new Date(earliest.getTime() + (MAX_DAYS_AHEAD - 1) * 86_400_000);
  const day = (d: Date) => d.toISOString().slice(0, 10);
  const messages = await getServerMessages(lang);
  const patient = await prisma.user.findUnique({ where: { id: sessionUser.id }, select: { phone: true } });

  return (
    <div className="max-w-xl mx-auto px-5 md:px-8 pt-10 md:pt-16 pb-20" dir={lang === "ar" ? "rtl" : "ltr"}>
      <Link href="/doctors" className="text-link text-sm">{t.back}</Link>
      <h1 className="mt-4 text-3xl md:text-4xl font-medium text-ink">{t.title}</h1>
      <p className="mt-2 text-lg text-ink-soft">
        {t.with} {asLocalized(doctor.name)[lang]} · {asLocalized(doctor.specialty)[lang]}
      </p>
      {doctor.userId ? (
        <>
          <p className="mt-4 text-ink-soft">{t.hours} {asLocalized(doctor.availability)[lang]}</p>
          <p className="mt-2 mb-8 text-sm text-ink-mute">{patient?.phone ? t.privacy : t.privacyNoPhone}</p>
          <BookingForm
            doctorId={doctor.id}
            minDate={day(earliest)}
            maxDate={day(latest)}
            maxNote={MAX_NOTE_LENGTH}
            weekdays={availableWeekdays(doctor.availability)}
            unavailableDay={messages.appointmentDayUnavailable}
            labels={t.labels}
          />
        </>
      ) : (
        <div className="surface mt-6 p-6">
          <p className="text-ink">{messages.doctorNotAccepting}</p>
          {/\d/.test(doctor.phone) && (
            <a href={`tel:${doctor.phone.replace(/[^+\d]/g, "")}`} className="btn btn-primary min-h-11 mt-4">
              {t.call} <bdi dir="ltr">{doctor.phone}</bdi>
            </a>
          )}
        </div>
      )}
    </div>
  );
}

import Link from "@/components/LocaleLink";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { localePath, routeLang, type LangParams } from "@/lib/i18n-routing";
import { asLocalized } from "@/lib/types";
import { APPOINTMENT_STATUSES, appointmentToday, isAppointmentStatus, isExpiredRequest, isFutureVisit, nextStatuses, type AppointmentStatus } from "@/lib/appointments";
import AppointmentStatusSelect from "./AppointmentStatusSelect";
import MarkNotificationsRead from "../appointments/MarkNotificationsRead";

const PAGE_SIZE = 20;

const COPY = {
  ar: {
    title: "المرضى والمواعيد",
    intro: "الطلبات التي وصلتك من المرضى. أكّد الموعد أو ألغِه، وأنهِه بعد الزيارة.",
    notLinked: "حسابك غير مرتبط بملف طبيب بعد. اطلب من مدير المنصة ربطه.",
    stats: { patients: "عدد المرضى", upcoming: "مواعيد مؤكدة قادمة", pending: "طلبات تنتظر ردك" },
    all: "الكل",
    patient: "المريض",
    date: "اليوم المطلوب",
    note: "ملاحظة",
    phone: "الهاتف",
    status: "الحالة",
    empty: "لا توجد مواعيد في هذه الحالة.",
    statusLabel: "حالة الموعد",
    expired: "انتهى موعده دون رد",
    updates: "إلغاءات من المرضى",
    newBadge: "جديد",
    cancelled: (patient: string, day: string) => `${patient} ألغى موعد يوم ${day}.`,
    error: "تعذّر حفظ الحالة. حاول مرة أخرى.",
    prev: "السابق",
    next: "التالي",
    page: (n: number, total: number) => `صفحة ${n} من ${total}`,
    statuses: { PENDING: "بانتظار الرد", CONFIRMED: "مؤكد", COMPLETED: "تمت الزيارة", CANCELLED: "ملغى" } as Record<AppointmentStatus, string>,
  },
  en: {
    title: "Patients and appointments",
    intro: "Requests patients have sent you. Confirm or cancel a visit, and mark it done afterwards.",
    notLinked: "Your account is not linked to a doctor profile yet. Ask the platform admin to link it.",
    stats: { patients: "Patients", upcoming: "Confirmed upcoming", pending: "Waiting for your answer" },
    all: "All",
    patient: "Patient",
    date: "Requested day",
    note: "Note",
    phone: "Phone",
    status: "Status",
    empty: "No appointments with this status.",
    statusLabel: "Appointment status",
    expired: "Expired without an answer",
    updates: "Cancelled by patients",
    newBadge: "New",
    cancelled: (patient: string, day: string) => `${patient} cancelled the visit on ${day}.`,
    error: "Could not save the status. Try again.",
    prev: "Previous",
    next: "Next",
    page: (n: number, total: number) => `Page ${n} of ${total}`,
    statuses: { PENDING: "Waiting", CONFIRMED: "Confirmed", COMPLETED: "Done", CANCELLED: "Cancelled" } as Record<AppointmentStatus, string>,
  },
};

// Reads the session cookie, so it is always rendered per request.
export const dynamic = "force-dynamic";

export default async function PatientsPage({
  params: routeParams,
  searchParams,
}: {
  searchParams: Promise<{ status?: string; page?: string }>;
} & LangParams) {
  const [lang, sessionUser, params] = await Promise.all([routeLang(routeParams), getSessionUser(), searchParams]);
  if (!sessionUser || sessionUser.role !== "DOCTOR") redirect(localePath(lang, "/dashboard"));

  const t = COPY[lang];
  const isAr = lang === "ar";
  const num = (n: number) => n.toLocaleString(isAr ? "ar" : "en");

  const doctor = await prisma.doctor.findUnique({ where: { userId: sessionUser.id }, select: { id: true } });
  if (!doctor) {
    return (
      <div className="p-4 md:p-8 max-w-3xl mx-auto" dir={isAr ? "rtl" : "ltr"}>
        <h1 className="text-3xl md:text-4xl font-medium text-ink">{t.title}</h1>
        <p className="mt-4 text-ink-soft text-lg">{t.notLinked}</p>
      </div>
    );
  }

  const statusFilter = isAppointmentStatus(params.status) ? params.status : undefined;
  const requestedPage = Math.max(1, Math.floor(Number(params.page)) || 1);
  const where = { doctorId: doctor.id, ...(statusFilter ? { status: statusFilter } : {}) };
  const todayUtc = appointmentToday();

  const total = await prisma.appointment.count({ where });
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(requestedPage, totalPages);

  const [appointments, grouped, patients, upcoming, pending, cancellations] = await Promise.all([
    prisma.appointment.findMany({
      where,
      orderBy: [{ preferredDate: "asc" }, { id: "asc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: { id: true, preferredDate: true, note: true, status: true, patient: { select: { name: true, phone: true } } },
    }),
    prisma.appointment.groupBy({ by: ["status"], where: { doctorId: doctor.id }, _count: { _all: true } }),
    prisma.appointment.groupBy({ by: ["patientId"], where: { doctorId: doctor.id, status: { not: "CANCELLED" } } }),
    prisma.appointment.count({ where: { doctorId: doctor.id, status: "CONFIRMED", preferredDate: { gte: todayUtc } } }),
    prisma.appointment.count({ where: { doctorId: doctor.id, status: "PENDING", preferredDate: { gte: todayUtc } } }),
    prisma.notification.findMany({
      where: { userId: sessionUser.id, status: "PATIENT_CANCELLED" },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: { id: true, doctorName: true, visitDate: true, read: true },
    }),
  ]);
  const counts = new Map(grouped.map((g) => [g.status, g._count._all]));
  const allCount = grouped.reduce((sum, g) => sum + g._count._all, 0);

  const dateFormat = new Intl.DateTimeFormat(isAr ? "ar" : "en", { dateStyle: "medium", timeZone: "UTC" });
  const href = (status: string | undefined, p = 1) => {
    const q = new URLSearchParams();
    if (status) q.set("status", status);
    if (p > 1) q.set("page", String(p));
    const s = q.toString();
    return s ? `/dashboard/patients?${s}` : "/dashboard/patients";
  };

  const tabs: { key: string | undefined; label: string; count: number }[] = [
    { key: undefined, label: t.all, count: allCount },
    ...APPOINTMENT_STATUSES.map((s) => ({ key: s as string | undefined, label: t.statuses[s], count: counts.get(s) ?? 0 })),
  ];
  const stats = [
    { title: t.stats.patients, value: num(patients.length) },
    { title: t.stats.upcoming, value: num(upcoming) },
    { title: t.stats.pending, value: num(pending) },
  ];

  return (
    <div className="p-4 md:p-8 max-w-6xl mx-auto" dir={isAr ? "rtl" : "ltr"}>
      <header className="mb-8 text-start">
        <h1 className="text-3xl md:text-4xl font-medium text-ink">{t.title}</h1>
        <p className="text-ink-soft text-lg mt-2 max-w-2xl">{t.intro}</p>
      </header>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-x-8 gap-y-6 mb-10">
        {stats.map((s) => (
          <div key={s.title} className="border-t-2 border-ink pt-3">
            <p className="text-sm text-ink-soft font-medium">{s.title}</p>
            <p className="text-4xl font-medium text-ink mt-1 tabular-nums font-display">{s.value}</p>
          </div>
        ))}
      </div>

      {cancellations.length > 0 && (
        <section aria-labelledby="cancellations-heading" className="mb-10">
          <h2 id="cancellations-heading" className="text-xl font-medium text-ink mb-3">{t.updates}</h2>
          <ul className="surface divide-y divide-line">
            {cancellations.map((c) => (
              <li key={c.id} className={`px-5 py-3 ${c.read ? "text-ink-soft" : "text-ink font-medium"}`}>
                {!c.read && <span className="me-2 inline-block rounded bg-olive-100 px-1.5 py-0.5 text-xs text-olive-900">{t.newBadge}</span>}
                {t.cancelled(asLocalized(c.doctorName)[lang], dateFormat.format(c.visitDate))}
              </li>
            ))}
          </ul>
        </section>
      )}
      {cancellations.some((c) => !c.read) && <MarkNotificationsRead />}

      <nav aria-label={t.status} className="flex flex-wrap gap-2 mb-6">
        {tabs.map((tab) => (
          <Link
            key={tab.key ?? "all"}
            href={href(tab.key)}
            aria-current={tab.key === statusFilter ? "page" : undefined}
            className="chip"
          >
            {tab.label} <span className="tabular-nums opacity-80">({num(tab.count)})</span>
          </Link>
        ))}
      </nav>

      <div className="surface overflow-hidden">
        {appointments.length === 0 ? (
          <p className="p-10 text-center text-ink-mute">{t.empty}</p>
        ) : (
          <div className="relative overflow-x-auto">
            <table role="table" className="stack-table w-full border-collapse text-start">
              <thead role="rowgroup" className="bg-paper-deep border-b border-line">
                <tr role="row">
                  {[t.patient, t.date, t.note, t.phone, t.status].map((h) => (
                    <th key={h} role="columnheader" scope="col" className="px-5 py-3 text-start text-sm font-medium text-ink-mute">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody role="rowgroup" className="divide-y divide-line align-top">
                {appointments.map((a) => {
                  const status = isAppointmentStatus(a.status) ? a.status : "PENDING";
                  return (
                    <tr key={a.id} role="row">
                      <th role="rowheader" scope="row" className="px-5 py-4 text-start font-medium text-ink">{a.patient.name}</th>
                      <td role="cell" data-label={t.date} className="px-5 py-4 text-ink-soft whitespace-nowrap">{dateFormat.format(a.preferredDate)}</td>
                      <td role="cell" data-label={t.note} className="px-5 py-4 text-ink-soft min-w-56 max-w-md whitespace-pre-line">{a.note ?? "—"}</td>
                      <td role="cell" data-label={t.phone} className="px-5 py-4 text-ink-soft whitespace-nowrap"><bdi dir="ltr">{a.patient.phone || "—"}</bdi></td>
                      <td role="cell" data-label={t.status} className="px-5 py-4">
                        {isExpiredRequest(a.status, a.preferredDate) && <p className="mb-1 text-sm text-clay-700">{t.expired}</p>}
                        <AppointmentStatusSelect
                          appointmentId={a.id}
                          status={status}
                          options={nextStatuses(status).filter((s) => s !== "CONFIRMED" || !isExpiredRequest(a.status, a.preferredDate))}
                          notYet={isFutureVisit(a.preferredDate) ? ["COMPLETED"] : []}
                          labels={t.statuses}
                          ariaLabel={`${t.statusLabel}: ${a.patient.name}`}
                          errorText={t.error}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {totalPages > 1 && (
        <nav aria-label={t.page(page, totalPages)} className="mt-6 flex items-center justify-between gap-4">
          {page > 1 ? <Link className="text-link" href={href(statusFilter, page - 1)}>{t.prev}</Link> : <span />}
          <span className="text-sm text-ink-mute">{t.page(page, totalPages)}</span>
          {page < totalPages ? <Link className="text-link" href={href(statusFilter, page + 1)}>{t.next}</Link> : <span />}
        </nav>
      )}
    </div>
  );
}

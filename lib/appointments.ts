import { getGazaDateParts, getReservationTargetDate } from "@/lib/dates";

export const APPOINTMENT_STATUSES = ["PENDING", "CONFIRMED", "COMPLETED", "CANCELLED"] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

export const MAX_DAYS_AHEAD = 60;
export const MAX_NOTE_LENGTH = 500;
// Appointments carry a day, not a time, so a doctor's load is capped per day.
export const MAX_APPOINTMENTS_PER_DAY = 10;

export function isAppointmentStatus(value: unknown): value is AppointmentStatus {
  return typeof value === "string" && (APPOINTMENT_STATUSES as readonly string[]).includes(value);
}

const DOCTOR_TRANSITIONS: Record<AppointmentStatus, AppointmentStatus[]> = {
  PENDING: ["CONFIRMED", "CANCELLED"],
  CONFIRMED: ["COMPLETED", "CANCELLED"],
  COMPLETED: [],
  CANCELLED: [],
};

export function nextStatuses(from: string): AppointmentStatus[] {
  return isAppointmentStatus(from) ? DOCTOR_TRANSITIONS[from] : [];
}

export function canDoctorMove(from: string, to: string): boolean {
  return isAppointmentStatus(from) && isAppointmentStatus(to) && DOCTOR_TRANSITIONS[from].includes(to);
}

// Cancelled and completed visits no longer take a slot.
export const ACTIVE_STATUSES: AppointmentStatus[] = ["PENDING", "CONFIRMED"];

export function canPatientCancel(status: string): boolean {
  return status === "PENDING" || status === "CONFIRMED";
}

// "YYYY-MM-DD" from the booking form -> that day at 00:00 UTC, or null if it is not a real day
// between tomorrow (Gaza time) and MAX_DAYS_AHEAD days later.
export function parseAppointmentDate(value: unknown, now: Date = new Date()): Date | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) return null;

  const earliest = getReservationTargetDate(now);
  const latest = new Date(earliest.getTime() + (MAX_DAYS_AHEAD - 1) * 86_400_000);
  return date >= earliest && date <= latest ? date : null;
}

// Today in Gaza as appointment days are stored: that calendar date at 00:00 UTC.
export function appointmentToday(now: Date = new Date()): Date {
  const { year, month, day } = getGazaDateParts(now);
  return new Date(Date.UTC(year, month - 1, day));
}

// A request nobody answered before its day passed. Shown as expired; the stored status stays PENDING.
export function isExpiredRequest(status: string, preferredDate: Date, now: Date = new Date()): boolean {
  return status === "PENDING" && preferredDate < appointmentToday(now);
}

// A visit cannot be marked as done before its day.
export function isFutureVisit(preferredDate: Date, now: Date = new Date()): boolean {
  return preferredDate > appointmentToday(now);
}

const DAY_NAMES = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

// The weekdays (0 = Sunday) named in a doctor's English availability text, e.g. "Sun-Thu, 9:00 AM - 2:00 PM"
// or "Mon, Wed, Thu, ...". null when no days can be read from it, so that nothing is blocked by a guess.
export function availableWeekdays(availability: unknown): number[] | null {
  const text = (availability as { en?: unknown } | null)?.en;
  if (typeof text !== "string") return null;
  const days = new Set<number>();
  const dayPart = text.split(/\d/)[0].toLowerCase();
  const names = "(sun|mon|tue|wed|thu|fri|sat)[a-z]*";
  for (const [, from, to] of dayPart.matchAll(new RegExp(`\\b${names}(?:\\s*(?:-|–|to)\\s*${names})?`, "g"))) {
    const start = DAY_NAMES.indexOf(from);
    const end = to ? DAY_NAMES.indexOf(to) : start;
    for (let d = start; ; d = (d + 1) % 7) {
      days.add(d);
      if (d === end) break;
    }
  }
  return days.size ? [...days].sort((a, b) => a - b) : null;
}

export interface DoctorStats {
  patients: number;
  upcoming: number;
  pending: number;
}

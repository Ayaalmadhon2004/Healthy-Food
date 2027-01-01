---
title: Doctors and appointments
type: subsystem
created: 2026-11-04
updated: 2026-12-30
sources:
  - code: app/actions/appointmentActions.ts
  - code: lib/appointments.ts
  - code: app/actions/statsActions.ts
  - code: app/api/doctors/route.ts
  - code: app/api/notifications/unread/route.ts
  - code: app/[lang]/doctors/book/page.tsx
  - code: app/[lang]/dashboard/patients/page.tsx
  - code: app/[lang]/dashboard/appointments/page.tsx
  - code: app/[lang]/dashboard/doctors/page.tsx
  - code: components/NotificationBell.tsx
  - code: prisma/schema.prisma
  - code: tests/appointments.test.js
  - code: app/[lang]/doctors/book/BookingForm.tsx
verified_at: d2d86b7
---

# Doctors and appointments

`Doctor` profiles are seeded and shown at `/[lang]/doctors`. A signed-in user requests a visit at `/[lang]/doctors/book`; the doctor manages requests from `/dashboard/patients`; the patient sees them in `/dashboard/appointments`.

## Booking

`requestAppointmentAction` takes a doctor id, a day string `YYYY-MM-DD` and a note (max 500 chars). `parseAppointmentDate` accepts real days from tomorrow (Gaza) up to 60 days ahead ([[gaza-time-and-reservation-day]]). A doctor cannot book with themself, and a profile with no linked account refuses requests (nobody could answer them; the page shows the phone number instead). Days outside the weekdays read from the doctor's English `availability` text are refused (`availableWeekdays`, `lib/appointments.ts`; when none can be read, nothing is blocked). Appointments carry a day, not a time, so each doctor accepts at most 10 active (`PENDING` or `CONFIRMED`) requests per day. `Appointment` is unique on patient, doctor and day: a second live request is "duplicate", and asking again after a cancellation reopens the same row as `PENDING`. One account may send 10 requests an hour (`appointment:<userId>`).

> ⚠️ The per-day count and the insert must stay in the same `Serializable` transaction (`app/actions/appointmentActions.ts:54`), retried on Prisma `P2034`. Without it two patients can both take the last slot.

## Status flow

Statuses: `PENDING`, `CONFIRMED`, `COMPLETED`, `CANCELLED`. A doctor may move PENDING to CONFIRMED or CANCELLED, and CONFIRMED to COMPLETED or CANCELLED (`canDoctorMove`); finished states are final. A request whose day passed cannot be confirmed (shown as expired, stored as `PENDING`), and a visit cannot be completed before its day. A patient may cancel PENDING or CONFIRMED (`cancelMyAppointmentAction`). Cancelled and completed visits free the slot.

> ⚠️ `updateAppointmentStatusAction` puts the old status in the `updateMany` where clause and writes the patient's `Notification` in the same transaction. That stops two quick clicks skipping a step and guarantees a status change is never silent. Do not split them. Only the doctor linked to that appointment may change it.

## Notifications

When a patient cancels, the doctor gets a `PATIENT_CANCELLED` notification, listed on `/dashboard/patients`. `Notification` copies the doctor's name and visit date so the message still reads right if the appointment is deleted. `GET /api/notifications/unread` returns `{ count }` (0 when signed out) for the navbar bell, with `no-store`; `markNotificationsReadAction` marks all as read.

> ⚠️ In a `PATIENT_CANCELLED` row the `doctorName` column holds the PATIENT's name. Read it by status.

## Linking doctor accounts

An `ADMIN` links a user account to a doctor profile by email (`linkDoctorAccountAction`, page `/dashboard/doctors`): the account's role becomes `DOCTOR`; an empty email unlinks and returns the old account to `USER`. `ORG` and `ADMIN` accounts are refused so they are not locked out. See [[auth-and-roles]].

> ⚠️ `GET /api/doctors` selects public fields only, leaving out phone and email. Keep it that way when adding columns.

`getDoctorStatsAction` gives the doctor dashboard cards (distinct patients, upcoming confirmed visits, pending requests that have not expired).

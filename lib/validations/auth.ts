import { z } from "zod";
import type { ServerMessages } from "@/lib/i18n";

// The auth provider refuses more than 72 bytes (an Arabic letter takes two).
export const PASSWORD_MAX_BYTES = 72;
const EMAIL_MAX = 254;

// Schemas are built per request so validation messages come out in the request's language.
export function createLoginSchema(m: ServerMessages) {
  return z.object({
    email: z
      .string()
      .trim()
      .min(1, m.emailRequired)
      .max(EMAIL_MAX, m.emailInvalidAddress)
      .email(m.emailInvalidAddress)
      .toLowerCase(),
    password: z
      .string()
      .min(1, m.passwordRequired)
      .max(128, m.passwordTooLong),
  });
}

export function createSignupSchema(m: ServerMessages) {
  return z.object({
    name: z
      .string()
      .trim()
      .min(2, m.nameTooShort)
      .max(50, m.nameTooLong),
    email: z
      .string()
      .trim()
      .min(1, m.emailRequired)
      .max(EMAIL_MAX, m.emailInvalidFormat)
      .email(m.emailInvalidFormat)
      .toLowerCase(),
    password: z
      .string()
      .min(8, m.passwordTooShort)
      .regex(/[A-Z]/, m.passwordNeedsUpper)
      .regex(/[0-9]/, m.passwordNeedsNumber)
      .regex(/[^a-zA-Z0-9]/, m.passwordNeedsSpecial)
      .refine((value) => new TextEncoder().encode(value).length <= PASSWORD_MAX_BYTES, m.passwordTooLong),
  });
}

export type LoginInput = z.infer<ReturnType<typeof createLoginSchema>>;
export type SignupInput = z.infer<ReturnType<typeof createSignupSchema>>;

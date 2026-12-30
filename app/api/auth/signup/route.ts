import { getSupabaseAdmin } from "@/lib/supabase/server"
import { prisma } from "@/lib/prisma"
import { NextResponse } from "next/server"
import { getServerMessages } from "@/lib/i18n";
import { rateLimit, getClientIp } from "@/lib/rateLimit"
import { createSignupSchema } from "@/lib/validations/auth"

export async function POST(req: Request) {
  const m = await getServerMessages();
  // Two counters. A generous one for every request, and the strict one only for complete, valid
  // forms, so that correcting typing mistakes does not lock anyone (or a whole shared network) out.
  const ip = getClientIp(req);
  const tooMany = (retryAfter: number) =>
    NextResponse.json(
      { error: m.tooManyAttempts },
      { status: 429, headers: { "Retry-After": String(retryAfter) } }
    );
  const attempts = await rateLimit(`signup-attempt:${ip}`, { limit: 30, windowMs: 600000 });
  if (!attempts.ok) return tooMany(attempts.retryAfter);

  if (!req.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return NextResponse.json({ error: m.invalidData }, { status: 415 });
  }

  try {
    const body = await req.json()

    const validation = createSignupSchema(m).safeParse(body)

    if (!validation.success) {
      const errors = validation.error.flatten().fieldErrors;
      
      const fieldErrors: Record<string, string> = {};
      for (const [key, messages] of Object.entries(errors)) {
        if (messages?.[0]) {
          fieldErrors[key] = messages[0];
        }
      }

      return NextResponse.json(
        { error: m.validationFailed, fieldErrors },
        { status: 400 }
      );
    }

    const { name, email, password } = validation.data

    const limited = await rateLimit(`signup:${ip}`, { limit: 5, windowMs: 600000 });
    if (!limited.ok) return tooMany(limited.retryAfter);

    const existingUser = await prisma.user.findUnique({
      where: { email },
    })

    if (existingUser) {
      return NextResponse.json(
        { error: m.emailRegistered },
        { status: 409 }
      );
    }

    const supabaseAdmin = getSupabaseAdmin()

    if (!supabaseAdmin) {
      console.error("Supabase Admin Keys are missing in .env");
      return NextResponse.json(
        { error: m.serverConfigError },
        { status: 500 }
      );
    }

    const { data: auth, error: authError } =
      await supabaseAdmin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
      })

    if (authError || !auth.user) {
      // The provider's own text is English and can describe internals: log it, answer in the visitor's language.
      console.error("Signup auth provider error:", authError?.message);
      return NextResponse.json(
        { error: m.authProviderError },
        { status: 400 }
      );
    }

    try {
      const user = await prisma.user.create({
        data: {
          id: auth.user.id,
          name,
          email,
          phone: "",
          dietary_preferences: [],
          health_goals: [],
        },
      })

      return NextResponse.json(
        {
          success: true,
          user: { id: user.id, name: user.name, email: user.email },
        },
        { status: 201 }
      );
    } catch (prismaError) {
      await supabaseAdmin.auth.admin.deleteUser(auth.user.id)
      console.error("Prisma DB Error:", prismaError)
      return NextResponse.json(
        { error: m.databaseError },
        { status: 500 }
      );
    }
    
  } catch (error: unknown) {
    console.error("Global Signup API Error:", error instanceof Error ? error.message : error)
    return NextResponse.json(
      { error: m.signupFailed },
      { status: 500 }
    );
  }
}
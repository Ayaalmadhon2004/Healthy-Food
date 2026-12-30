import { createSupabaseServerClient } from "@/lib/supabase/server";
import { prisma } from "@/lib/prisma";
import { NextResponse } from "next/server"
import { getServerMessages } from "@/lib/i18n";
import { rateLimit, getClientIp } from "@/lib/rateLimit";
import { createLoginSchema } from "@/lib/validations/auth";
import { formatFavorite } from "@/lib/favorites";
import type { User as UserData } from "@/hooks/useUserData";

export async function POST(request: Request) {
  const m = await getServerMessages();
  const limited = await rateLimit(`login:${getClientIp(request)}`, { limit: 10, windowMs: 60000 });
  if (!limited.ok) {
    return NextResponse.json(
      { error: m.tooManyAttempts },
      { status: 429, headers: { "Retry-After": String(limited.retryAfter) } }
    );
  }

  // A form on another site can post text/plain but not JSON: this stops signing visitors into someone else's account.
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return NextResponse.json({ error: m.invalidData }, { status: 415 });
  }

  try {
    const body = await request.json();
    const validation = createLoginSchema(m).safeParse(body);

    if (!validation.success) {
      return NextResponse.json({ error: m.invalidData }, { status: 400 });
    }

    const { email, password } = validation.data;
    const supabase = await createSupabaseServerClient();

    if (!supabase) {
      return NextResponse.json({ error: m.authUnavailable }, { status: 500 });
    }

    const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
      email, 
      password,
    });

    if (authError || !authData.user) {
      return NextResponse.json({ error: m.invalidCredentials }, { status: 401 });
    }

    let userData: UserData | null = null;
    // null = could not be read, so the client keeps what it has instead of emptying it.
    let formattedFavorites: Record<string, unknown>[] | null = null;

    try {
      const user = await prisma.user.findUnique({
        where: { id: authData.user.id },
        include: { favorites: { orderBy: { createdAt: "asc" } } }
      });

      if (user) {
        userData = {
          id: user.id,
          name: user.name ?? "",
          email: user.email,
          role: user.role as UserData["role"]
        };
        
        formattedFavorites = user.favorites.map(formatFavorite);
      }
    } catch (prismaError) {
      console.error("Prisma Fetch Error:", prismaError);
      userData = { 
        id: authData.user.id, 
        email: authData.user.email ?? "", 
        name: "", 
        role: "USER" 
      };
    }

    if (!userData) {
      return NextResponse.json({ error: m.profileNotFound }, { status: 404 });
    }

    return NextResponse.json({ 
      success: true, 
      user: userData, 
      favorites: formattedFavorites 
    }, { status: 200 });

  } catch (error: unknown) {
    console.error("Login Error:", error);
    return NextResponse.json({ error: m.serverError }, { status: 500 });
  }
}
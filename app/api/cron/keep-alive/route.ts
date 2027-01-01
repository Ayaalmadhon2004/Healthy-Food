import { prisma } from "@/lib/prisma";
import { NextResponse } from "next/server";
import { getServerMessages } from "@/lib/i18n";
import { isCronRequest } from "@/lib/cron";

export async function GET(request: Request) {
  const m = await getServerMessages();
  if (!isCronRequest(request)) {
    return NextResponse.json({ status: "Error", message: m.cronUnauthorized }, { status: 401 });
  }

  try {
    await prisma.user.findFirst({ select: { id: true } });

    return NextResponse.json({ 
      status: "Success", 
      message: "Database is awake!",
      timestamp: new Date().toISOString() 
    });
  } catch {
    return NextResponse.json({ status: "Error", message: m.cronWakeFailed }, { status: 500 });
  }
}
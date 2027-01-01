"use server";
import { prisma } from "@/lib/prisma";
import { revalidateLocalized } from "@/lib/revalidate";
import { getSessionUser, isOrgRole } from "@/lib/auth";
import { getServerMessages } from "@/lib/i18n";
import { rateLimit } from "@/lib/rateLimit";
import { isReportStatus } from "@/lib/reportStatus";

const REPORT_LIMIT = { limit: 5, windowMs: 10 * 60 * 1000 };

export async function submitAreaReportAction(formData: FormData): Promise<{ success: true } | { error: string }> {
  const areaName = formData.get("areaName");
  const description = formData.get("description");

  const sessionUser = await getSessionUser();
  if (!sessionUser) return { error: (await getServerMessages()).unauthorized };
  const userId = sessionUser.id;

  if (typeof areaName !== "string" || typeof description !== "string" ||
      !areaName.trim() || !description.trim() ||
      areaName.length > 200 || description.length > 2000) {
    return { error: (await getServerMessages()).invalidData };
  }

  const limited = await rateLimit(`report:${userId}`, REPORT_LIMIT);
  if (!limited.ok) return { error: (await getServerMessages()).tooManyAttempts };

  try {
    await prisma.areaReport.create({
      data: {
        areaName,
        description,
        userId,
        status: "pending", 
      },
    });
  } catch (error) {
    console.error("Prisma Error:", error);
    return { error: (await getServerMessages()).reportSaveFailed };
  }

  revalidateLocalized("/dashboard");
  return { success: true };
}

// The dashboard shows the newest few; /dashboard/reports pages through the rest itself.
export async function getRecentReportsAction() {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser || !isOrgRole(sessionUser.role)) {
      return { success: false, error: (await getServerMessages()).unauthorized };
    }

    const reports = await prisma.areaReport.findMany({
      orderBy: { createdAt: "desc" },
      take: 5,
      select: { id: true, areaName: true, description: true, status: true, createdAt: true },
    });

    return { success: true, reports };
  } catch (error) {
    console.error("Error fetching reports:", error);
    return { success: false, error: (await getServerMessages()).reportsFetchFailed };
  }
}

export async function updateReportStatusAction(
  reportId: number,
  status: string,
): Promise<{ success: true } | { success: false; error: string }> {
  const sessionUser = await getSessionUser();
  if (!sessionUser || !isOrgRole(sessionUser.role)) {
    return { success: false, error: (await getServerMessages()).unauthorized };
  }
  if (!Number.isInteger(reportId) || !isReportStatus(status)) {
    return { success: false, error: (await getServerMessages()).invalidData };
  }

  try {
    await prisma.areaReport.update({ where: { id: reportId }, data: { status } });
  } catch (error) {
    console.error("Report status update failed:", error);
    return { success: false, error: (await getServerMessages()).reportSaveFailed };
  }

  revalidateLocalized("/dashboard/reports");
  revalidateLocalized("/dashboard");
  return { success: true };
}

import { redirect } from "next/navigation";
import { getCurrentUserRole } from "@/app/actions/authActions";
import { localePath, routeLang, type LangParams } from "@/lib/i18n-routing";
import OrganizationClient from "./OrganizationClient";

// Depends on the session and on ?page=. A prerendered copy would hand one visitor's page number to everyone.
export const dynamic = "force-dynamic";

export default async function OrganizationPage({
  params,
  searchParams,
}: LangParams & { searchParams: Promise<{ page?: string }> }) {
  const [lang, role, { page }] = await Promise.all([routeLang(params), getCurrentUserRole(), searchParams]);
  if (role !== "ADMIN" && role !== "ORG") redirect(localePath(lang, "/dashboard"));

  return <OrganizationClient currentPage={Number(page) || 1} />;
}

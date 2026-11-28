import { redirect } from "next/navigation";
import { requireSession } from "@/lib/auth";
import { DashboardClient } from "./dashboard-client";

export default async function DashboardPage() {
  try {
    const session = await requireSession();
    return <DashboardClient session={session} />;
  } catch {
    redirect("/login");
  }
}
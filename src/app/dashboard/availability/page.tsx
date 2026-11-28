import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { AvailabilityClient } from "./availability-client";

export default async function AvailabilityPage() {
  try { await requireOwner(); } catch { redirect("/dashboard"); }
  return <AvailabilityClient />;
}
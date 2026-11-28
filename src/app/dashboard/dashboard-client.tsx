"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { SessionUser } from "@/lib/auth";

type Booking = {
  id: string;
  status: "PENDING" | "CONFIRMED" | "CANCELLED" | "COMPLETED" | "NO_SHOW";
  startsAt: string;
  endsAt: string;
  notes: string | null;
  customer: { name: string; email: string };
  service: { name: string };
  stylist: { id: string; name: string; color: string };
};

function fmt(iso: string) {
  return new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));
}

function startOfWeek(d: Date) {
  const x = new Date(d);
  const day = x.getDay();
  x.setDate(x.getDate() - day);
  x.setHours(0, 0, 0, 0);
  return x;
}

export function DashboardClient({ session }: { session: SessionUser }) {
  const router = useRouter();
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [stylistId, setStylistId] = useState("");
  const [weekStart, setWeekStart] = useState(() => startOfWeek(new Date()));

  const weekEnd = useMemo(() => {
    const d = new Date(weekStart);
    d.setDate(d.getDate() + 7);
    return d;
  }, [weekStart]);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        from: weekStart.toISOString(),
        to: weekEnd.toISOString(),
      });
      if (status) params.set("status", status);
      if (stylistId) params.set("stylistId", stylistId);
      const res = await fetch(`/api/staff/bookings?${params.toString()}`);
      const data = (await res.json()) as { bookings?: Booking[]; error?: string };
      if (!res.ok) throw new Error(data.error || "Failed to load bookings");
      setBookings(data.bookings ?? []);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Failed to load bookings");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, [status, stylistId, weekStart]); // eslint-disable-line react-hooks/exhaustive-deps

  async function setBookingStatus(id: string, nextStatus: "COMPLETED" | "NO_SHOW") {
    setError(null);
    const res = await fetch(`/api/staff/bookings/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: nextStatus }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) { setError(data.error || "Update failed"); return; }
    await load();
  }

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  const stylists = useMemo(() => {
    const map = new Map<string, { id: string; name: string }>();
    bookings.forEach((b) => map.set(b.stylist.id, { id: b.stylist.id, name: b.stylist.name }));
    return [...map.values()];
  }, [bookings]);

  return (
    <main className="min-h-screen bg-zinc-50 px-6 py-10 text-zinc-900">
      <div className="mx-auto max-w-6xl">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-sm font-semibold uppercase tracking-widest text-rose-600">Fade &amp; Co.</p>
            <h1 className="mt-2 text-3xl font-bold tracking-tight">Staff dashboard</h1>
            <p className="text-sm text-zinc-600">Signed in as {session.name} ({session.role})</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {session.role === "OWNER" && (
              <>
                <a href="/dashboard/services" className="rounded-lg border border-zinc-300 px-3 py-2 text-sm font-medium">Services</a>
                <a href="/dashboard/stylists" className="rounded-lg border border-zinc-300 px-3 py-2 text-sm font-medium">Stylists</a>
                <a href="/dashboard/availability" className="rounded-lg border border-zinc-300 px-3 py-2 text-sm font-medium">Availability</a>
              </>
            )}
            <button onClick={logout} className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium">Sign out</button>
          </div>
        </div>

        <div className="mt-6 grid gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-zinc-200 sm:grid-cols-4">
          <label className="text-sm">
            <span className="text-zinc-600">Week starting</span>
            <input type="date" value={weekStart.toISOString().slice(0, 10)} onChange={(e) => setWeekStart(startOfWeek(new Date(e.target.value + "T00:00:00")))} className="mt-1 block w-full rounded-lg border border-zinc-300 px-3 py-2" />
          </label>
          <label className="text-sm">
            <span className="text-zinc-600">Status</span>
            <select value={status} onChange={(e) => setStatus(e.target.value)} className="mt-1 block w-full rounded-lg border border-zinc-300 px-3 py-2">
              <option value="">All</option>
              {["PENDING", "CONFIRMED", "CANCELLED", "COMPLETED", "NO_SHOW"].map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
          {session.role === "OWNER" && (
            <label className="text-sm">
              <span className="text-zinc-600">Stylist</span>
              <select value={stylistId} onChange={(e) => setStylistId(e.target.value)} className="mt-1 block w-full rounded-lg border border-zinc-300 px-3 py-2">
                <option value="">All stylists</option>
                {stylists.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
          )}
          <div className="flex items-end text-sm text-zinc-500">{weekStart.toLocaleDateString()} - {new Date(weekEnd.getTime() - 1).toLocaleDateString()}</div>
        </div>

        {error && <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}

        <div className="mt-6 overflow-x-auto rounded-2xl bg-white shadow-sm ring-1 ring-zinc-200">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-zinc-50 text-zinc-600">
              <tr>
                <th className="px-4 py-3">When</th>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">Service</th>
                <th className="px-4 py-3">Stylist</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td className="px-4 py-6 text-zinc-500" colSpan={6}>Loading...</td></tr>
              ) : bookings.length === 0 ? (
                <tr><td className="px-4 py-6 text-zinc-500" colSpan={6}>No bookings in this range.</td></tr>
              ) : bookings.map((b) => (
                <tr key={b.id} className="border-t border-zinc-100 align-top">
                  <td className="px-4 py-3">{fmt(b.startsAt)}</td>
                  <td className="px-4 py-3"><div className="font-medium">{b.customer.name}</div><div className="text-zinc-500">{b.customer.email}</div></td>
                  <td className="px-4 py-3">{b.service.name}</td>
                  <td className="px-4 py-3"><span className="inline-flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: b.stylist.color }} />{b.stylist.name}</span></td>
                  <td className="px-4 py-3">{b.status}</td>
                  <td className="px-4 py-3">
                    {b.status === "CONFIRMED" ? (
                      <div className="flex gap-2">
                        <button onClick={() => void setBookingStatus(b.id, "COMPLETED")} className="rounded-md border border-zinc-300 px-2 py-1 text-xs">Complete</button>
                        <button onClick={() => void setBookingStatus(b.id, "NO_SHOW")} className="rounded-md border border-zinc-300 px-2 py-1 text-xs">No-show</button>
                      </div>
                    ) : <span className="text-zinc-400">—</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </main>
  );
}
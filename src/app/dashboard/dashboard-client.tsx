'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  addDaysToDay,
  dateInZone,
  daySpanInZone,
  formatDayLabel,
  startOfWeekDay,
  todayInZone,
} from '@/lib/day-range';
import type { SessionUser } from '@/lib/auth';
import { EARLY_STATUS_GRACE_MIN } from '@/lib/booking-rules';
import { getJson, toErrorMessage } from '@/lib/api-error';
import { EmptyState, ErrorState, LoadingBlock } from '@/components/feedback';

type Booking = {
  id: string;
  status:
    | 'PENDING'
    | 'CONFIRMED'
    | 'IN_PROGRESS'
    | 'CANCELLED'
    | 'COMPLETED'
    | 'NO_SHOW';
  startsAt: string;
  endsAt: string;
  notes: string | null;
  customer: { name: string; email: string };
  service: { name: string };
  stylist: { id: string; name: string; color: string };
};

type View = 'list' | 'week';

function fmt(iso: string, timeZone: string) {
  return new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone,
  }).format(new Date(iso));
}

function fmtTime(iso: string, timeZone: string) {
  return new Intl.DateTimeFormat('en-US', {
    timeStyle: 'short',
    timeZone,
  }).format(new Date(iso));
}

const STATUS_STYLES: Record<Booking['status'], string> = {
  PENDING: 'bg-amber-100 text-amber-800 ring-amber-200',
  CONFIRMED: 'bg-emerald-100 text-emerald-800 ring-emerald-200',
  IN_PROGRESS: 'bg-purple-100 text-purple-800 ring-purple-200',
  CANCELLED: 'bg-zinc-100 text-zinc-600 ring-zinc-200',
  COMPLETED: 'bg-sky-100 text-sky-800 ring-sky-200',
  NO_SHOW: 'bg-red-100 text-red-800 ring-red-200',
};

export function DashboardClient({
  session,
  timeZone,
}: {
  session: SessionUser;
  timeZone: string;
}) {
  const router = useRouter();
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [stylistId, setStylistId] = useState('');
  const [weekStartDay, setWeekStartDay] = useState(() =>
    startOfWeekDay(todayInZone(timeZone)),
  );
  const [view, setView] = useState<View>('list');
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const days = useMemo(
    () =>
      Array.from({ length: 7 }, (_, index) =>
        addDaysToDay(weekStartDay, index),
      ),
    [weekStartDay],
  );

  const today = todayInZone(timeZone);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const { from, to } = daySpanInZone(weekStartDay, 7, timeZone);
      const params = new URLSearchParams({ from, to });
      if (status) params.set('status', status);
      if (stylistId) params.set('stylistId', stylistId);
      const data = await getJson<{ bookings?: Booking[] }>(
        `/api/staff/bookings?${params.toString()}`,
      );
      setBookings(data.bookings ?? []);
    } catch (e: unknown) {
      setError(toErrorMessage(e, 'Failed to load bookings'));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [status, stylistId, weekStartDay, timeZone]); // eslint-disable-line react-hooks/exhaustive-deps

  async function setBookingStatus(
    id: string,
    nextStatus: 'IN_PROGRESS' | 'COMPLETED' | 'NO_SHOW',
  ) {
    setError(null);
    try {
      await getJson(
        `/api/staff/bookings/${id}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: nextStatus }),
        },
        'Update failed',
      );
      await load();
    } catch (e: unknown) {
      setError(toErrorMessage(e, 'Update failed'));
    }
  }

  function statusTiming(startsAt: string) {
    const startMs = new Date(startsAt).getTime();
    const graceMs = EARLY_STATUS_GRACE_MIN * 60_000;
    return {
      canStart: nowMs >= startMs - graceMs,
      canNoShow: nowMs >= startMs,
    };
  }

  async function logout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.push('/login');
    router.refresh();
  }

  const stylists = useMemo(() => {
    const map = new Map<string, { id: string; name: string }>();
    bookings.forEach((b) =>
      map.set(b.stylist.id, { id: b.stylist.id, name: b.stylist.name }),
    );
    return [...map.values()];
  }, [bookings]);

  const bookingsByDay = useMemo(() => {
    const byDay = new Map<string, Booking[]>();
    for (const booking of bookings) {
      const key = dateInZone(new Date(booking.startsAt), timeZone);
      const list = byDay.get(key);
      if (list) list.push(booking);
      else byDay.set(key, [booking]);
    }
    for (const list of byDay.values()) {
      list.sort(
        (a, b) =>
          new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime(),
      );
    }
    return days.map((day) => byDay.get(day) ?? []);
  }, [bookings, days, timeZone]);

  const hasFilters = status !== '' || stylistId !== '';

  const emptyState = (
    <EmptyState
      title={
        hasFilters ? 'No bookings match these filters' : 'No bookings this week'
      }
      description={
        hasFilters
          ? 'Try another week, or clear the status and stylist filters.'
          : 'Nothing is scheduled for this week yet. Bookings customers make online appear here.'
      }
    >
      {hasFilters ? (
        <button
          type="button"
          onClick={() => {
            setStatus('');
            setStylistId('');
          }}
          className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm font-medium text-zinc-700 hover:bg-zinc-50"
        >
          Clear filters
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setWeekStartDay((day) => addDaysToDay(day, 7))}
          className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm font-medium text-zinc-700 hover:bg-zinc-50"
        >
          Go to next week
        </button>
      )}
    </EmptyState>
  );

  return (
    <main className="min-h-screen bg-zinc-50 px-6 py-10 text-zinc-900">
      <div className="mx-auto max-w-6xl">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-sm font-semibold uppercase tracking-widest text-rose-600">
              Fade &amp; Co.
            </p>
            <h1 className="mt-2 text-3xl font-bold tracking-tight">
              Staff dashboard
            </h1>
            <p className="text-sm text-zinc-600">
              Signed in as {session.name} ({session.role})
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {session.role === 'OWNER' && (
              <>
                <a
                  href="/dashboard/services"
                  className="rounded-lg border border-zinc-300 px-3 py-2 text-sm font-medium"
                >
                  Services
                </a>
                <a
                  href="/dashboard/stylists"
                  className="rounded-lg border border-zinc-300 px-3 py-2 text-sm font-medium"
                >
                  Stylists
                </a>
                <a
                  href="/dashboard/availability"
                  className="rounded-lg border border-zinc-300 px-3 py-2 text-sm font-medium"
                >
                  Availability
                </a>
              </>
            )}
            <button
              onClick={logout}
              className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium"
            >
              Sign out
            </button>
          </div>
        </div>

        <div className="mt-6 grid gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-zinc-200 sm:grid-cols-4">
          <label className="text-sm">
            <span className="text-zinc-600">Week starting</span>
            <input
              type="date"
              value={weekStartDay}
              onChange={(e) => {
                if (e.target.value)
                  setWeekStartDay(startOfWeekDay(e.target.value));
              }}
              className="mt-1 block w-full rounded-lg border border-zinc-300 px-3 py-2"
            />
          </label>
          <label className="text-sm">
            <span className="text-zinc-600">Status</span>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="mt-1 block w-full rounded-lg border border-zinc-300 px-3 py-2"
            >
              <option value="">All</option>
              {[
                'PENDING',
                'CONFIRMED',
                'IN_PROGRESS',
                'CANCELLED',
                'COMPLETED',
                'NO_SHOW',
              ].map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          {session.role === 'OWNER' && (
            <label className="text-sm">
              <span className="text-zinc-600">Stylist</span>
              <select
                value={stylistId}
                onChange={(e) => setStylistId(e.target.value)}
                className="mt-1 block w-full rounded-lg border border-zinc-300 px-3 py-2"
              >
                <option value="">All stylists</option>
                {stylists.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="flex flex-col justify-end gap-1 text-sm text-zinc-500">
            <span
              className="font-medium text-zinc-700"
              title="Counts the bookings loaded for this week; filters apply."
            >
              {loading
                ? 'Counting bookings…'
                : `${bookings.length} booking${bookings.length === 1 ? '' : 's'} ${status || stylistId ? 'match' : 'this week'}`}
            </span>
            <span>
              {formatDayLabel(weekStartDay, { month: 'short', day: 'numeric' })}{' '}
              -{' '}
              {formatDayLabel(addDaysToDay(weekStartDay, 6), {
                month: 'short',
                day: 'numeric',
              })}
            </span>
            <span className="text-xs">Times shown in {timeZone}</span>
          </div>
        </div>

        <div className="mt-4 flex gap-2">
          <button
            onClick={() => setView('list')}
            className={`rounded-lg px-3 py-2 text-sm font-medium ring-1 ${view === 'list' ? 'bg-zinc-900 text-white ring-zinc-900' : 'bg-white text-zinc-700 ring-zinc-300'}`}
          >
            List
          </button>
          <button
            onClick={() => setView('week')}
            className={`rounded-lg px-3 py-2 text-sm font-medium ring-1 ${view === 'week' ? 'bg-zinc-900 text-white ring-zinc-900' : 'bg-white text-zinc-700 ring-zinc-300'}`}
          >
            Week
          </button>
        </div>

        {error && (
          <div className="mt-4">
            <ErrorState
              title={
                bookings.length === 0 && !loading
                  ? "Couldn't load the schedule"
                  : "That update didn't go through"
              }
              message={error}
              onRetry={
                bookings.length === 0 && !loading
                  ? () => void load()
                  : undefined
              }
            />
          </div>
        )}

        {view === 'list' ? (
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
                  <tr>
                    <td className="px-4 py-6" colSpan={6}>
                      <LoadingBlock label="Loading bookings" rows={4} />
                    </td>
                  </tr>
                ) : bookings.length === 0 ? (
                  <tr>
                    <td className="px-4 py-4" colSpan={6}>
                      {emptyState}
                    </td>
                  </tr>
                ) : (
                  bookings.map((b) => {
                    const timing = statusTiming(b.startsAt);
                    return (
                      <tr
                        key={b.id}
                        className="border-t border-zinc-100 align-top"
                      >
                        <td className="px-4 py-3">
                          {fmt(b.startsAt, timeZone)}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium">{b.customer.name}</div>
                          <div className="text-zinc-500">
                            {b.customer.email}
                          </div>
                          {b.notes && (
                            <div className="mt-2 max-w-xs whitespace-pre-line break-words rounded-md bg-amber-50 px-2 py-1 text-xs text-amber-900 ring-1 ring-amber-200">
                              <span className="font-semibold">Note: </span>
                              {b.notes}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3">{b.service.name}</td>
                        <td className="px-4 py-3">
                          <span className="inline-flex items-center gap-2">
                            <span
                              className="h-2.5 w-2.5 rounded-full"
                              style={{ backgroundColor: b.stylist.color }}
                            />
                            {b.stylist.name}
                          </span>
                        </td>
                        <td className="px-4 py-3">{b.status}</td>
                        <td className="px-4 py-3">
                          {b.status === 'CONFIRMED' && timing.canStart ? (
                            <div className="flex gap-2">
                              <button
                                onClick={() =>
                                  void setBookingStatus(b.id, 'IN_PROGRESS')
                                }
                                className="rounded-md border border-zinc-300 px-2 py-1 text-xs"
                              >
                                Start
                              </button>
                              {timing.canNoShow && (
                                <button
                                  onClick={() =>
                                    void setBookingStatus(b.id, 'NO_SHOW')
                                  }
                                  className="rounded-md border border-zinc-300 px-2 py-1 text-xs"
                                >
                                  No-show
                                </button>
                              )}
                            </div>
                          ) : b.status === 'IN_PROGRESS' ? (
                            <div className="flex gap-2">
                              <button
                                onClick={() =>
                                  void setBookingStatus(b.id, 'COMPLETED')
                                }
                                className="rounded-md border border-zinc-300 px-2 py-1 text-xs"
                              >
                                Complete
                              </button>
                              <button
                                onClick={() =>
                                  void setBookingStatus(b.id, 'NO_SHOW')
                                }
                                className="rounded-md border border-zinc-300 px-2 py-1 text-xs"
                              >
                                No-show
                              </button>
                            </div>
                          ) : (
                            <span
                              className="text-zinc-400"
                              title={
                                b.status === 'CONFIRMED'
                                  ? `Actions unlock ${EARLY_STATUS_GRACE_MIN} min before the start`
                                  : undefined
                              }
                            >
                              —
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="mt-6 overflow-x-auto rounded-2xl bg-white shadow-sm ring-1 ring-zinc-200">
            {loading ? (
              <div className="p-4">
                <LoadingBlock label="Loading week" rows={4} />
              </div>
            ) : bookings.length === 0 ? (
              <div className="p-4">{emptyState}</div>
            ) : (
              <div className="grid min-w-[980px] grid-cols-7 divide-x divide-zinc-200">
                {days.map((day, i) => {
                  const dayBookings = bookingsByDay[i];
                  const isToday = day === today;
                  return (
                    <div key={day} className="min-h-[220px]">
                      <div
                        className={`border-b border-zinc-200 px-3 py-2 ${isToday ? 'bg-rose-50' : 'bg-zinc-50'}`}
                      >
                        <div className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
                          {formatDayLabel(day, { weekday: 'short' })}
                        </div>
                        <div
                          className={`text-sm font-medium ${isToday ? 'text-rose-700' : 'text-zinc-800'}`}
                        >
                          {formatDayLabel(day, {
                            month: 'short',
                            day: 'numeric',
                          })}
                        </div>
                      </div>
                      <div className="space-y-2 p-2">
                        {dayBookings.length === 0 ? (
                          <div className="px-1 py-2 text-xs text-zinc-400">
                            No bookings
                          </div>
                        ) : (
                          dayBookings.map((b) => {
                            const timing = statusTiming(b.startsAt);
                            return (
                              <div
                                key={b.id}
                                className="rounded-lg border border-zinc-200 bg-white p-2 text-xs shadow-sm"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-medium text-zinc-800">
                                    {fmtTime(b.startsAt, timeZone)}
                                  </span>
                                  <span
                                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium ring-1 ${STATUS_STYLES[b.status]}`}
                                  >
                                    {b.status}
                                  </span>
                                </div>
                                <div className="mt-1 font-medium text-zinc-900">
                                  {b.customer.name}
                                </div>
                                <div className="text-zinc-600">
                                  {b.service.name}
                                </div>
                                {b.notes && (
                                  <p
                                    className="mt-1 line-clamp-3 whitespace-pre-line break-words rounded bg-amber-50 px-1.5 py-1 text-[11px] text-amber-900 ring-1 ring-amber-200"
                                    title={b.notes}
                                  >
                                    {b.notes}
                                  </p>
                                )}
                                <div className="mt-1 inline-flex items-center gap-1 text-zinc-600">
                                  <span
                                    className="h-2 w-2 rounded-full"
                                    style={{ backgroundColor: b.stylist.color }}
                                  />
                                  {b.stylist.name}
                                </div>
                                {b.status === 'CONFIRMED' &&
                                  timing.canStart && (
                                    <div className="mt-2 flex flex-wrap gap-1">
                                      <button
                                        onClick={() =>
                                          void setBookingStatus(
                                            b.id,
                                            'IN_PROGRESS',
                                          )
                                        }
                                        className="whitespace-nowrap rounded border border-zinc-300 px-1.5 py-0.5"
                                      >
                                        Start
                                      </button>
                                      {timing.canNoShow && (
                                        <button
                                          onClick={() =>
                                            void setBookingStatus(
                                              b.id,
                                              'NO_SHOW',
                                            )
                                          }
                                          className="whitespace-nowrap rounded border border-zinc-300 px-1.5 py-0.5"
                                        >
                                          No-show
                                        </button>
                                      )}
                                    </div>
                                  )}
                                {b.status === 'IN_PROGRESS' && (
                                  <div className="mt-2 flex flex-wrap gap-1">
                                    <button
                                      onClick={() =>
                                        void setBookingStatus(b.id, 'COMPLETED')
                                      }
                                      className="whitespace-nowrap rounded border border-zinc-300 px-1.5 py-0.5"
                                    >
                                      Complete
                                    </button>
                                    <button
                                      onClick={() =>
                                        void setBookingStatus(b.id, 'NO_SHOW')
                                      }
                                      className="whitespace-nowrap rounded border border-zinc-300 px-1.5 py-0.5"
                                    >
                                      No-show
                                    </button>
                                  </div>
                                )}
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </main>
  );
}

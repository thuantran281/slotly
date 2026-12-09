'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { dateInZone, dayRangeInZone } from '@/lib/day-range';
import { ApiError, getJson, toErrorMessage } from '@/lib/api-error';
import { EmptyState, ErrorState, LoadingBlock } from '@/components/feedback';

type BookingView = {
  booking: {
    id: string;
    status: string;
    startsAt: string;
    endsAt: string;
    cancelToken: string;
    notes: string | null;
    cancelledAt: string | null;
    canModify: boolean;
  };
  customer: { name: string; email: string };
  service: {
    id: string;
    name: string;
    durationMin: number;
    priceCents: number;
  };
  stylist: { id: string; name: string; color: string };
  business: { slug: string; timezone: string; name: string };
};

function formatDateTime(iso: string, tz: string) {
  return new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: tz,
  }).format(new Date(iso));
}
function formatTime(iso: string, tz: string) {
  return new Intl.DateTimeFormat('en-US', {
    timeStyle: 'short',
    timeZone: tz,
  }).format(new Date(iso));
}

export function ManageBooking({ token }: { token: string }) {
  const [view, setView] = useState<BookingView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [errorStatus, setErrorStatus] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  const [rescheduling, setRescheduling] = useState(false);
  const [day, setDay] = useState('');
  const [slots, setSlots] = useState<string[]>([]);
  const [slotsTz, setSlotsTz] = useState('UTC');
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [newStartsAt, setNewStartsAt] = useState('');

  async function load() {
    setLoading(true);
    setError(null);
    setErrorStatus(null);
    try {
      const data = await getJson<BookingView>(
        `/api/public/bookings/${encodeURIComponent(token)}`,
      );
      setView(data);
      setSlotsTz(data.business.timezone);
      setDay(
        dateInZone(new Date(data.booking.startsAt), data.business.timezone),
      );
    } catch (e: unknown) {
      setError(toErrorMessage(e, 'Failed to load booking'));
      setErrorStatus(e instanceof ApiError ? e.status : null);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  useEffect(() => {
    if (!rescheduling || !view || !day) return;
    let active = true;
    setLoadingSlots(true);
    setError(null);
    setNewStartsAt('');
    const { from, to } = dayRangeInZone(day, view.business.timezone);
    const params = new URLSearchParams({
      stylistId: view.stylist.id,
      serviceId: view.service.id,
      from,
      to,
    });
    getJson<{ tz: string; slots: string[] }>(
      `/api/public/${view.business.slug}/availability?${params.toString()}`,
    )
      .then((data) => {
        if (!active) return;
        setSlotsTz(data.tz || view.business.timezone);
        setSlots(data.slots);
      })
      .catch((e: unknown) => {
        if (!active) return;
        setError(toErrorMessage(e, 'Failed to load slots'));
      })
      .finally(() => {
        if (active) setLoadingSlots(false);
      });
    return () => {
      active = false;
    };
  }, [rescheduling, view, day]);

  async function cancelBooking() {
    if (!view) return;
    if (!confirm('Cancel this appointment?')) return;
    setBusy(true);
    setError(null);
    try {
      const data = await getJson<BookingView>(
        `/api/public/bookings/${encodeURIComponent(token)}/cancel`,
        { method: 'POST' },
        'Cancel failed',
      );
      setView(data);
      setRescheduling(false);
    } catch (e: unknown) {
      setError(toErrorMessage(e, 'Cancel failed'));
    } finally {
      setBusy(false);
    }
  }

  async function rescheduleBooking() {
    if (!view || !newStartsAt) return;
    setBusy(true);
    setError(null);
    try {
      const data = await getJson<BookingView>(
        `/api/public/bookings/${encodeURIComponent(token)}/reschedule`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ startsAt: newStartsAt }),
        },
        'Reschedule failed',
      );
      setView(data);
      setRescheduling(false);
      setNewStartsAt('');
    } catch (e: unknown) {
      setError(toErrorMessage(e, 'Reschedule failed'));
    } finally {
      setBusy(false);
    }
  }

  const statusColor = useMemo(() => {
    switch (view?.booking.status) {
      case 'CONFIRMED':
        return 'text-emerald-700 bg-emerald-50';
      case 'IN_PROGRESS':
        return 'text-purple-700 bg-purple-50';
      case 'CANCELLED':
        return 'text-zinc-700 bg-zinc-100';
      default:
        return 'text-amber-700 bg-amber-50';
    }
  }, [view?.booking.status]);

  if (loading) {
    return (
      <main className="min-h-screen bg-zinc-50 px-6 py-12">
        <div className="mx-auto max-w-2xl rounded-2xl bg-white p-8 shadow-sm ring-1 ring-zinc-200">
          <LoadingBlock label="Loading booking" rows={4} />
        </div>
      </main>
    );
  }
  if (error && !view) {
    if (errorStatus === 404) {
      return (
        <main className="min-h-screen bg-zinc-50 px-6 py-12">
          <div className="mx-auto max-w-2xl rounded-2xl bg-white p-8 shadow-sm ring-1 ring-zinc-200">
            <p className="text-sm font-semibold uppercase tracking-widest text-rose-600">
              Slotly
            </p>
            <h1 className="mt-3 text-3xl font-bold tracking-tight">
              This link isn&apos;t valid
            </h1>
            <p className="mt-3 text-zinc-600">
              We couldn&apos;t find a booking for this link. It may have been
              replaced, or the address was copied incorrectly. If you just
              booked, use the manage link in your confirmation email.
            </p>
            <Link
              href="/"
              className="mt-6 inline-flex rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700"
            >
              Go to the booking page
            </Link>
          </div>
        </main>
      );
    }
    return (
      <main className="min-h-screen bg-zinc-50 px-6 py-12">
        <div className="mx-auto max-w-2xl">
          <ErrorState
            title="Couldn't load this booking"
            message={error}
            onRetry={() => void load()}
          />
        </div>
      </main>
    );
  }
  if (!view) {
    return (
      <main className="min-h-screen bg-zinc-50 px-6 py-12">
        <div className="mx-auto max-w-2xl">
          <EmptyState
            title="Booking not found"
            description="This link doesn't point at a booking we can show."
          />
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-zinc-50 px-6 py-12 text-zinc-900">
      <div className="mx-auto max-w-2xl rounded-2xl bg-white p-8 shadow-sm ring-1 ring-zinc-200">
        <p className="text-sm font-semibold uppercase tracking-widest text-rose-600">
          {view.business.name}
        </p>
        <div className="mt-3 flex items-center gap-3">
          <h1 className="text-3xl font-bold tracking-tight">
            Your appointment
          </h1>
          <span
            className={`rounded-full px-2.5 py-1 text-xs font-medium ${statusColor}`}
          >
            {view.booking.status}
          </span>
        </div>

        {error && (
          <div className="mt-4">
            <ErrorState message={error} />
          </div>
        )}

        <dl className="mt-6 grid gap-3 text-sm">
          <div>
            <dt className="text-zinc-500">Service</dt>
            <dd className="font-medium">{view.service.name}</dd>
          </div>
          <div>
            <dt className="text-zinc-500">Stylist</dt>
            <dd className="font-medium">{view.stylist.name}</dd>
          </div>
          <div>
            <dt className="text-zinc-500">When</dt>
            <dd className="font-medium">
              {formatDateTime(view.booking.startsAt, view.business.timezone)}
            </dd>
          </div>
          <div>
            <dt className="text-zinc-500">Customer</dt>
            <dd className="font-medium">
              {view.customer.name} ({view.customer.email})
            </dd>
          </div>
          {view.booking.notes && (
            <div>
              <dt className="text-zinc-500">Notes</dt>
              <dd className="font-medium">{view.booking.notes}</dd>
            </div>
          )}
        </dl>

        <a
          href={`/api/public/bookings/${token}/calendar`}
          className="mt-6 inline-flex rounded-lg border border-zinc-300 px-4 py-2 text-sm font-semibold text-zinc-700 hover:bg-zinc-50"
        >
          Add to calendar
        </a>

        {view.booking.canModify ? (
          <div className="mt-8 flex flex-wrap gap-3">
            <button
              type="button"
              disabled={busy}
              onClick={() => setRescheduling((v) => !v)}
              className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              {rescheduling ? 'Hide reschedule' : 'Reschedule'}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={cancelBooking}
              className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-semibold text-zinc-700 disabled:opacity-50"
            >
              Cancel booking
            </button>
          </div>
        ) : (
          <p className="mt-8 text-sm text-zinc-500">
            {view.booking.status === 'CANCELLED'
              ? 'This booking has been cancelled.'
              : 'This booking can no longer be changed online (within 24 hours of start or no longer active).'}
          </p>
        )}

        {rescheduling && view.booking.canModify && (
          <section className="mt-8 rounded-xl border border-zinc-200 p-4">
            <h2 className="font-semibold">Pick a new time</h2>
            <label className="mt-3 block text-sm">
              <span className="text-zinc-700">Date</span>
              <input
                type="date"
                value={day}
                onChange={(e) => setDay(e.target.value)}
                className="mt-1 block rounded-lg border border-zinc-300 px-3 py-2"
              />
            </label>
            <p className="mt-2 text-xs text-zinc-500">
              Times shown in {slotsTz}.
            </p>
            <div className="mt-4">
              {loadingSlots ? (
                <div className="mt-2">
                  <LoadingBlock label="Loading available times" rows={2} />
                </div>
              ) : slots.length === 0 ? (
                <p className="text-sm text-zinc-500">
                  No open times on this day. Try another date.
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {slots.map((slot) => (
                    <button
                      key={slot}
                      type="button"
                      onClick={() => setNewStartsAt(slot)}
                      className={`rounded-lg border px-3 py-2 text-sm ${newStartsAt === slot ? 'border-rose-500 bg-rose-50 font-medium' : 'border-zinc-200'}`}
                    >
                      {formatTime(slot, slotsTz)}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <button
              type="button"
              disabled={busy || !newStartsAt}
              onClick={rescheduleBooking}
              className="mt-4 rounded-lg bg-zinc-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              {busy ? 'Saving...' : 'Confirm new time'}
            </button>
          </section>
        )}
      </div>
    </main>
  );
}

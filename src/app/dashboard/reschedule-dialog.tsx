'use client';

import { useEffect, useState } from 'react';
import { dateInZone, dayRangeInZone } from '@/lib/day-range';
import { getJson, toErrorMessage } from '@/lib/api-error';
import { LoadingBlock } from '@/components/feedback';

type RescheduleBooking = {
  id: string;
  startsAt: string;
  customer: { name: string };
  service: { name: string };
  stylist: { name: string };
};

function formatDateTime(iso: string, timeZone: string) {
  return new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone,
  }).format(new Date(iso));
}

function formatTime(iso: string, timeZone: string) {
  return new Intl.DateTimeFormat('en-US', {
    timeStyle: 'short',
    timeZone,
  }).format(new Date(iso));
}

export function RescheduleDialog({
  booking,
  timeZone,
  onClose,
  onDone,
}: {
  booking: RescheduleBooking;
  timeZone: string;
  onClose: () => void;
  onDone: () => Promise<void> | void;
}) {
  const [day, setDay] = useState(() =>
    dateInZone(new Date(booking.startsAt), timeZone),
  );
  const [slots, setSlots] = useState<string[]>([]);
  const [selected, setSelected] = useState('');
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!day) {
      setSlots([]);
      setLoadingSlots(false);
      setSelected('');
      setError(null);
      return;
    }
    let active = true;
    setLoadingSlots(true);
    setError(null);
    setSelected('');
    const { from, to } = dayRangeInZone(day, timeZone);
    const params = new URLSearchParams({ from, to });
    getJson<{ slots: string[] }>(
      `/api/staff/bookings/${booking.id}/availability?${params.toString()}`,
      undefined,
      'Failed to load slots',
    )
      .then((data) => {
        if (active) setSlots(data.slots);
      })
      .catch((e: unknown) => {
        if (!active) return;
        setSlots([]);
        setError(toErrorMessage(e, 'Failed to load slots'));
      })
      .finally(() => {
        if (active) setLoadingSlots(false);
      });
    return () => {
      active = false;
    };
  }, [day, timeZone, booking.id]);

  async function submit() {
    if (!selected) return;
    setBusy(true);
    setError(null);
    try {
      await getJson(
        `/api/staff/bookings/${booking.id}/reschedule`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ startsAt: selected }),
        },
        'Reschedule failed',
      );
      await onDone();
      onClose();
    } catch (e: unknown) {
      setError(toErrorMessage(e, 'Reschedule failed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-900/40 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Reschedule booking"
        className="max-h-full w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-xl ring-1 ring-zinc-200"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold">Reschedule booking</h2>
            <p className="mt-1 text-sm text-zinc-600">
              {booking.customer.name} · {booking.service.name} ·{' '}
              {booking.stylist.name}
            </p>
            <p className="text-xs text-zinc-500">
              Currently {formatDateTime(booking.startsAt, timeZone)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-zinc-300 px-2 py-1 text-xs text-zinc-600"
          >
            Close
          </button>
        </div>

        <label className="mt-5 block text-sm">
          <span className="text-zinc-700">New date</span>
          <input
            type="date"
            value={day}
            onChange={(e) => setDay(e.target.value)}
            className="mt-1 block rounded-lg border border-zinc-300 px-3 py-2"
          />
        </label>
        <p className="mt-2 text-xs text-zinc-500">
          Times shown in {timeZone}. Staff can move appointments inside the
          customer&apos;s 24-hour cutoff, but not after they have started.
        </p>

        {error && (
          <p
            role="alert"
            className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700"
          >
            {error}
          </p>
        )}

        <div className="mt-4">
          {loadingSlots ? (
            <LoadingBlock label="Loading available times" rows={2} />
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
                  onClick={() => setSelected(slot)}
                  className={`rounded-lg border px-3 py-2 text-sm ${selected === slot ? 'border-rose-500 bg-rose-50 font-medium' : 'border-zinc-200'}`}
                >
                  {formatTime(slot, timeZone)}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 disabled:opacity-50"
          >
            Keep current time
          </button>
          <button
            type="button"
            onClick={() => void submit()}
            disabled={busy || !selected}
            className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
          >
            {busy ? 'Saving...' : 'Confirm new time'}
          </button>
        </div>
      </div>
    </div>
  );
}

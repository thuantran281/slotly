'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { dayRangeInZone, resolveTimeZone, todayInZone } from '@/lib/day-range';
import { ANY_STYLIST_ID } from '@/lib/booking-rules';
import { getJson, toErrorMessage } from '@/lib/api-error';
import { EmptyState, ErrorState, LoadingBlock } from '@/components/feedback';

type Service = {
  id: string;
  name: string;
  durationMin: number;
  bufferAfterMin: number;
  priceCents: number;
};

type Stylist = {
  id: string;
  name: string;
  color: string;
};

type BookingResult = {
  booking: {
    id: string;
    status: string;
    startsAt: string;
    endsAt: string;
    cancelToken: string;
    managePath: string;
  };
  stylist: { id: string; name: string };
};

function formatPrice(cents: number) {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
  }).format(cents / 100);
}

function formatSlot(iso: string, tz: string) {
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

export function BookingFlow({ slug }: { slug: string }) {
  const [businessName, setBusinessName] = useState('Slotly');
  const [services, setServices] = useState<Service[]>([]);
  const [stylists, setStylists] = useState<Stylist[]>([]);
  const [slots, setSlots] = useState<string[]>([]);
  const [slotsTz, setSlotsTz] = useState('UTC');

  const [serviceId, setServiceId] = useState('');
  const [stylistId, setStylistId] = useState('');
  const [day, setDay] = useState('');
  const [timeZone, setTimeZone] = useState(() => resolveTimeZone());
  const [startsAt, setStartsAt] = useState('');

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [notes, setNotes] = useState('');

  const [loadingServices, setLoadingServices] = useState(true);
  const [loadingStylists, setLoadingStylists] = useState(false);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<BookingResult | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const selectedService = useMemo(
    () => services.find((s) => s.id === serviceId) ?? null,
    [services, serviceId],
  );

  useEffect(() => {
    let active = true;
    setLoadingServices(true);
    setError(null);
    getJson<{
      services: Service[];
      timezone: string;
      business: { name: string };
    }>(`/api/public/${slug}/services`)
      .then((data) => {
        if (!active) return;
        setBusinessName(data.business?.name || 'Slotly');
        setServices(data.services);
        const zone = resolveTimeZone(data.timezone);
        setTimeZone(zone);
        setDay((current) => current || todayInZone(zone));
      })
      .catch((e: unknown) => {
        if (!active) return;
        setError(toErrorMessage(e, 'Failed to load services'));
      })
      .finally(() => {
        if (active) setLoadingServices(false);
      });
    return () => {
      active = false;
    };
  }, [slug, reloadKey]);

  useEffect(() => {
    if (!serviceId) {
      setStylists([]);
      setStylistId('');
      return;
    }
    let active = true;
    setLoadingStylists(true);
    setError(null);
    setStylistId('');
    setStartsAt('');
    setSlots([]);
    getJson<{ stylists: Stylist[] }>(
      `/api/public/${slug}/stylists?serviceId=${encodeURIComponent(serviceId)}`,
    )
      .then((data) => {
        if (!active) return;
        setStylists(data.stylists);
      })
      .catch((e: unknown) => {
        if (!active) return;
        setError(toErrorMessage(e, 'Failed to load stylists'));
      })
      .finally(() => {
        if (active) setLoadingStylists(false);
      });
    return () => {
      active = false;
    };
  }, [slug, serviceId, reloadKey]);

  useEffect(() => {
    if (!serviceId || !stylistId || !day) {
      setSlots([]);
      return;
    }
    let active = true;
    setLoadingSlots(true);
    setError(null);
    setStartsAt('');
    const { from, to } = dayRangeInZone(day, timeZone);
    const params = new URLSearchParams({
      stylistId,
      serviceId,
      from,
      to,
    });
    getJson<{ tz: string; slots: string[] }>(
      `/api/public/${slug}/availability?${params.toString()}`,
    )
      .then((data) => {
        if (!active) return;
        setSlotsTz(data.tz || timeZone);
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
  }, [slug, serviceId, stylistId, day, timeZone, reloadKey]);

  async function submit() {
    if (!serviceId || !stylistId || !startsAt) return;
    setSubmitting(true);
    setError(null);
    try {
      const data = await getJson<BookingResult>(
        `/api/public/${slug}/bookings`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            stylistId,
            serviceId,
            startsAt,
            customer: {
              name,
              email,
              phone: phone || undefined,
            },
            notes: notes || undefined,
          }),
        },
        'Booking failed',
      );
      setResult(data);
    } catch (e: unknown) {
      setError(toErrorMessage(e, 'Booking failed'));
    } finally {
      setSubmitting(false);
    }
  }

  if (result) {
    return (
      <main className="min-h-screen bg-zinc-50 px-6 py-12 text-zinc-900">
        <div className="mx-auto max-w-2xl rounded-2xl bg-white p-8 shadow-sm ring-1 ring-zinc-200">
          <p className="text-sm font-semibold uppercase tracking-widest text-rose-600">
            Booking confirmed
          </p>
          <h1 className="mt-3 text-3xl font-bold tracking-tight">
            You're booked
          </h1>
          <p className="mt-3 text-zinc-600">
            {selectedService?.name} with {result.stylist.name} on{' '}
            {formatSlot(result.booking.startsAt, slotsTz)}.
          </p>
          <div className="mt-6 rounded-xl bg-zinc-50 p-4 text-sm text-zinc-700">
            <div>
              <span className="font-medium">Status:</span>{' '}
              {result.booking.status}
            </div>
            <div className="mt-1">
              <span className="font-medium">Booking ID:</span>{' '}
              {result.booking.id}
            </div>
            <div className="mt-1">
              <span className="font-medium">Manage link:</span>{' '}
              <a
                className="text-rose-600 underline"
                href={result.booking.managePath}
              >
                {result.booking.managePath}
              </a>
            </div>
            <div className="mt-1">
              <a
                className="font-medium text-rose-600 underline"
                href={`/api/public/bookings/${result.booking.cancelToken}/calendar`}
              >
                Add to calendar
              </a>
            </div>
          </div>
          <p className="mt-4 text-sm text-zinc-500">
            Save your manage link. It lets you view or change this booking
            without an account.
          </p>
        </div>
      </main>
    );
  }

  if (error && services.length === 0 && !loadingServices) {
    return (
      <main className="min-h-screen bg-zinc-50 px-6 py-12 text-zinc-900">
        <div className="mx-auto max-w-2xl space-y-4">
          <ErrorState
            title="Couldn't load this salon"
            message={error}
            onRetry={() => {
              setError(null);
              setReloadKey((key) => key + 1);
            }}
          />
          <Link
            href="/"
            className="inline-flex rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm font-medium text-zinc-700 hover:bg-zinc-50"
          >
            Back to home
          </Link>
        </div>
      </main>
    );
  }

  const canSubmit =
    !!serviceId &&
    !!stylistId &&
    !!startsAt &&
    name.trim().length > 0 &&
    email.trim().length > 0 &&
    !submitting;

  return (
    <main className="min-h-screen bg-zinc-50 px-6 py-12 text-zinc-900">
      <div className="mx-auto max-w-3xl">
        <p className="text-sm font-semibold uppercase tracking-widest text-rose-600">
          {businessName}
        </p>
        <h1 className="mt-3 text-4xl font-bold tracking-tight">
          Book an appointment
        </h1>
        <p className="mt-3 text-zinc-600">
          Pick a service, stylist, and time. No account needed.
        </p>

        {error && (
          <div className="mt-6">
            <ErrorState message={error} />
          </div>
        )}

        <div className="mt-8 grid gap-6">
          <section className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-zinc-200">
            <h2 className="text-lg font-semibold">1. Service</h2>
            {loadingServices ? (
              <div className="mt-4">
                <LoadingBlock label="Loading services" rows={2} />
              </div>
            ) : services.length === 0 ? (
              <div className="mt-4">
                <EmptyState
                  title="No services available"
                  description="This salon isn't taking online bookings for any service right now. Please check back soon."
                />
              </div>
            ) : (
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {services.map((service) => {
                  const active = service.id === serviceId;
                  return (
                    <button
                      key={service.id}
                      type="button"
                      onClick={() => setServiceId(service.id)}
                      className={`rounded-xl border p-4 text-left transition ${
                        active
                          ? 'border-rose-500 bg-rose-50'
                          : 'border-zinc-200 hover:border-zinc-300'
                      }`}
                    >
                      <div className="font-medium">{service.name}</div>
                      <div className="mt-1 text-sm text-zinc-600">
                        {service.durationMin} min ·{' '}
                        {formatPrice(service.priceCents)}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          <section className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-zinc-200">
            <h2 className="text-lg font-semibold">2. Stylist</h2>
            {!serviceId ? (
              <p className="mt-3 text-sm text-zinc-500">
                Select a service first.
              </p>
            ) : loadingStylists ? (
              <div className="mt-4">
                <LoadingBlock label="Loading stylists" rows={2} />
              </div>
            ) : stylists.length === 0 ? (
              <div className="mt-4">
                <EmptyState
                  title="No stylists offer this service"
                  description="Try choosing a different service above."
                />
              </div>
            ) : (
              <div className="mt-4 grid gap-3 sm:grid-cols-3">
                <button
                  type="button"
                  onClick={() => setStylistId(ANY_STYLIST_ID)}
                  className={`rounded-xl border p-4 text-left transition ${
                    stylistId === ANY_STYLIST_ID
                      ? 'border-rose-500 bg-rose-50'
                      : 'border-zinc-200 hover:border-zinc-300'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span className="inline-block h-3 w-3 rounded-full bg-zinc-400" />
                    <span className="font-medium">Any stylist</span>
                  </div>
                  <div className="mt-1 text-xs text-zinc-500">
                    First available
                  </div>
                </button>
                {stylists.map((stylist) => {
                  const active = stylist.id === stylistId;
                  return (
                    <button
                      key={stylist.id}
                      type="button"
                      onClick={() => setStylistId(stylist.id)}
                      className={`rounded-xl border p-4 text-left transition ${
                        active
                          ? 'border-rose-500 bg-rose-50'
                          : 'border-zinc-200 hover:border-zinc-300'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className="inline-block h-3 w-3 rounded-full"
                          style={{ backgroundColor: stylist.color }}
                        />
                        <span className="font-medium">{stylist.name}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          <section className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-zinc-200">
            <h2 className="text-lg font-semibold">3. Date &amp; time</h2>
            {!stylistId ? (
              <p className="mt-3 text-sm text-zinc-500">
                Select a stylist first.
              </p>
            ) : (
              <>
                <label className="mt-4 block text-sm font-medium text-zinc-700">
                  Date
                  <input
                    type="date"
                    value={day}
                    onChange={(e) => setDay(e.target.value)}
                    className="mt-1 block w-full rounded-lg border border-zinc-300 px-3 py-2 sm:w-56"
                  />
                </label>
                <p className="mt-2 text-xs text-zinc-500">
                  Times shown in {timeZone}.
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
                      {slots.map((slot) => {
                        const active = slot === startsAt;
                        return (
                          <button
                            key={slot}
                            type="button"
                            onClick={() => setStartsAt(slot)}
                            className={`rounded-lg border px-3 py-2 text-sm transition ${
                              active
                                ? 'border-rose-500 bg-rose-50 font-medium'
                                : 'border-zinc-200 hover:border-zinc-300'
                            }`}
                          >
                            {formatTime(slot, slotsTz)}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </>
            )}
          </section>

          <section className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-zinc-200">
            <h2 className="text-lg font-semibold">4. Your details</h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <label className="text-sm">
                <span className="font-medium text-zinc-700">Name</span>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="mt-1 block w-full rounded-lg border border-zinc-300 px-3 py-2"
                  autoComplete="name"
                  required
                />
              </label>
              <label className="text-sm">
                <span className="font-medium text-zinc-700">Email</span>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="mt-1 block w-full rounded-lg border border-zinc-300 px-3 py-2"
                  autoComplete="email"
                  required
                />
              </label>
              <label className="text-sm">
                <span className="font-medium text-zinc-700">
                  Phone (optional)
                </span>
                <input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="mt-1 block w-full rounded-lg border border-zinc-300 px-3 py-2"
                  autoComplete="tel"
                />
              </label>
              <label className="text-sm sm:col-span-2">
                <span className="font-medium text-zinc-700">
                  Notes (optional)
                </span>
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="mt-1 block w-full rounded-lg border border-zinc-300 px-3 py-2"
                  rows={3}
                />
              </label>
            </div>

            <div className="mt-6 flex items-center gap-4">
              <button
                type="button"
                disabled={!canSubmit}
                onClick={submit}
                className="rounded-lg bg-rose-600 px-5 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
              >
                {submitting ? 'Booking...' : 'Confirm booking'}
              </button>
              {selectedService && startsAt && (
                <p className="text-sm text-zinc-600">
                  {selectedService.name} · {formatSlot(startsAt, slotsTz)}
                </p>
              )}
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}

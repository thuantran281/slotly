'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { wallTimeToInstant } from '@/lib/day-range';
import { getJson, toErrorMessage } from '@/lib/api-error';
import { EmptyState, ErrorState, LoadingBlock } from '@/components/feedback';

type Rule = {
  id?: string;
  weekday: number;
  startTime: string;
  endTime: string;
};
type TimeOff = {
  id: string;
  startsAt: string;
  endsAt: string;
  reason: string | null;
};
type Stylist = {
  id: string;
  name: string;
  availability: Rule[];
  timeOff: TimeOff[];
};
const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function formatDateTime(iso: string, timeZone: string) {
  return new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone,
  }).format(new Date(iso));
}

export function AvailabilityClient({ timeZone }: { timeZone: string }) {
  const [stylists, setStylists] = useState<Stylist[]>([]);
  const [selected, setSelected] = useState('');
  const [rules, setRules] = useState<Rule[]>([]);
  const [timeOff, setTimeOff] = useState<TimeOff[]>([]);
  const [newRule, setNewRule] = useState<Rule>({
    weekday: 1,
    startTime: '09:00',
    endTime: '16:00',
  });
  const [newOff, setNewOff] = useState({
    startsAt: '',
    endsAt: '',
    reason: '',
  });
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  async function load() {
    const data = await getJson<{ stylists: Stylist[] }>('/api/stylists');
    setStylists(data.stylists);
    const s = data.stylists.find((x) => x.id === selected) ?? data.stylists[0];
    if (s) {
      setSelected(s.id);
      setRules(
        s.availability.map((r) => ({
          weekday: r.weekday,
          startTime: r.startTime,
          endTime: r.endTime,
        })),
      );
      setTimeOff(s.timeOff);
    }
  }

  async function reload() {
    setError(null);
    setLoading(true);
    try {
      await load();
    } catch (e) {
      setError(toErrorMessage(e, 'Failed to load'));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void reload();
  }, []); // eslint-disable-line

  useEffect(() => {
    const s = stylists.find((x) => x.id === selected);
    if (s) {
      setRules(
        s.availability.map((r) => ({
          weekday: r.weekday,
          startTime: r.startTime,
          endTime: r.endTime,
        })),
      );
      setTimeOff(s.timeOff);
    }
  }, [selected, stylists]);

  async function saveRules() {
    setError(null);
    try {
      await getJson(
        `/api/stylists/${selected}/availability`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ rules }),
        },
        'Save failed',
      );
      await reload();
    } catch (e) {
      setError(toErrorMessage(e, 'Save failed'));
    }
  }

  async function addTimeOff(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!newOff.startsAt || !newOff.endsAt) {
      setError('Pick a start and end time.');
      return;
    }
    let startsAt: Date;
    let endsAt: Date;
    try {
      startsAt = wallTimeToInstant(newOff.startsAt, timeZone);
      endsAt = wallTimeToInstant(newOff.endsAt, timeZone);
    } catch {
      setError('Invalid date or time.');
      return;
    }
    try {
      await getJson(
        `/api/stylists/${selected}/time-off`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            startsAt: startsAt.toISOString(),
            endsAt: endsAt.toISOString(),
            reason: newOff.reason || undefined,
          }),
        },
        'Add time off failed',
      );
      setNewOff({ startsAt: '', endsAt: '', reason: '' });
      await reload();
    } catch (e) {
      setError(toErrorMessage(e, 'Add time off failed'));
    }
  }

  async function removeTimeOff(id: string) {
    setError(null);
    try {
      await getJson(
        `/api/stylists/${selected}/time-off/${id}`,
        { method: 'DELETE' },
        'Delete failed',
      );
      await reload();
    } catch (e) {
      setError(toErrorMessage(e, 'Delete failed'));
    }
  }

  return (
    <main className="min-h-screen bg-zinc-50 px-6 py-10 text-zinc-900">
      <div className="mx-auto max-w-5xl">
        <div className="flex items-center justify-between">
          <h1 className="text-3xl font-bold">Availability & time off</h1>
          <Link href="/dashboard" className="text-sm text-rose-600 underline">
            Back to dashboard
          </Link>
        </div>
        {error && (
          <div className="mt-4">
            <ErrorState message={error} onRetry={() => void reload()} />
          </div>
        )}
        {loading ? (
          <div className="mt-6 rounded-2xl bg-white p-4 ring-1 ring-zinc-200">
            <LoadingBlock label="Loading availability" rows={5} />
          </div>
        ) : stylists.length === 0 ? (
          <div className="mt-6">
            <EmptyState
              title="No stylists yet"
              description="Add a stylist first, then set their weekly hours and time off here."
            >
              <Link
                href="/dashboard/stylists"
                className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm font-medium text-zinc-700 hover:bg-zinc-50"
              >
                Manage stylists
              </Link>
            </EmptyState>
          </div>
        ) : (
          <div className="mt-6 rounded-2xl bg-white p-4 ring-1 ring-zinc-200">
            <label className="text-sm">
              Stylist{' '}
              <select
                className="ml-2 rounded border px-2 py-1"
                value={selected}
                onChange={(e) => setSelected(e.target.value)}
              >
                {stylists.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>

            <h2 className="mt-6 font-semibold">Weekly rules</h2>
            <p className="mt-1 text-xs text-zinc-500">
              Wall-clock times in {timeZone}.
            </p>
            <div className="mt-2 space-y-2">
              {rules.length === 0 && (
                <p className="text-sm text-zinc-500">
                  No weekly hours yet. Add a rule below.
                </p>
              )}
              {rules.map((r, i) => (
                <div
                  key={i}
                  className="flex flex-wrap gap-2 items-center text-sm"
                >
                  <select
                    className="rounded border px-2 py-1"
                    value={r.weekday}
                    onChange={(e) =>
                      setRules(
                        rules.map((x, idx) =>
                          idx === i ? { ...x, weekday: +e.target.value } : x,
                        ),
                      )
                    }
                  >
                    {weekdays.map((d, di) => (
                      <option key={d} value={di}>
                        {d}
                      </option>
                    ))}
                  </select>
                  <input
                    className="rounded border px-2 py-1"
                    type="time"
                    value={r.startTime}
                    onChange={(e) =>
                      setRules(
                        rules.map((x, idx) =>
                          idx === i ? { ...x, startTime: e.target.value } : x,
                        ),
                      )
                    }
                  />
                  <span>to</span>
                  <input
                    className="rounded border px-2 py-1"
                    type="time"
                    value={r.endTime}
                    onChange={(e) =>
                      setRules(
                        rules.map((x, idx) =>
                          idx === i ? { ...x, endTime: e.target.value } : x,
                        ),
                      )
                    }
                  />
                  <button
                    onClick={() =>
                      setRules(rules.filter((_, idx) => idx !== i))
                    }
                    className="text-red-600"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
            <div className="mt-3 flex flex-wrap gap-2 items-center text-sm">
              <select
                className="rounded border px-2 py-1"
                value={newRule.weekday}
                onChange={(e) =>
                  setNewRule({ ...newRule, weekday: +e.target.value })
                }
              >
                {weekdays.map((d, di) => (
                  <option key={d} value={di}>
                    {d}
                  </option>
                ))}
              </select>
              <input
                className="rounded border px-2 py-1"
                type="time"
                value={newRule.startTime}
                onChange={(e) =>
                  setNewRule({ ...newRule, startTime: e.target.value })
                }
              />
              <input
                className="rounded border px-2 py-1"
                type="time"
                value={newRule.endTime}
                onChange={(e) =>
                  setNewRule({ ...newRule, endTime: e.target.value })
                }
              />
              <button
                onClick={() => setRules([...rules, newRule])}
                className="rounded border px-2 py-1"
              >
                Add rule
              </button>
              <button
                onClick={() => void saveRules()}
                className="rounded bg-rose-600 px-3 py-1 font-semibold text-white"
              >
                Save rules
              </button>
            </div>

            <h2 className="mt-8 font-semibold">Time off</h2>
            <p className="mt-1 text-xs text-zinc-500">Entered in {timeZone}.</p>
            <form
              onSubmit={addTimeOff}
              className="mt-2 flex flex-wrap gap-2 text-sm"
            >
              <input
                className="rounded border px-2 py-1"
                type="datetime-local"
                value={newOff.startsAt}
                onChange={(e) =>
                  setNewOff({ ...newOff, startsAt: e.target.value })
                }
                required
              />
              <input
                className="rounded border px-2 py-1"
                type="datetime-local"
                value={newOff.endsAt}
                onChange={(e) =>
                  setNewOff({ ...newOff, endsAt: e.target.value })
                }
                required
              />
              <input
                className="rounded border px-2 py-1"
                placeholder="Reason"
                value={newOff.reason}
                onChange={(e) =>
                  setNewOff({ ...newOff, reason: e.target.value })
                }
              />
              <button className="rounded bg-zinc-900 px-3 py-1 text-white">
                Add time off
              </button>
            </form>
            <div className="mt-3 space-y-2 text-sm">
              {timeOff.length === 0 ? (
                <p className="text-sm text-zinc-500">No time off scheduled.</p>
              ) : (
                timeOff.map((t) => (
                  <div
                    key={t.id}
                    className="flex items-center justify-between rounded border border-zinc-200 px-3 py-2"
                  >
                    <div>
                      {formatDateTime(t.startsAt, timeZone)} -{' '}
                      {formatDateTime(t.endsAt, timeZone)}{' '}
                      {t.reason ? `(${t.reason})` : ''}
                    </div>
                    <button
                      onClick={() => void removeTimeOff(t.id)}
                      className="text-red-600"
                    >
                      Delete
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </main>
  );
}

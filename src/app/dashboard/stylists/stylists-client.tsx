'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { EmptyState, ErrorState, LoadingBlock } from '@/components/feedback';
import { getJson, toErrorMessage } from '@/lib/api-error';

type Service = { id: string; name: string };
type Stylist = {
  id: string;
  name: string;
  color: string;
  isActive: boolean;
  services: { service: Service }[];
};

export function StylistsClient() {
  const [stylists, setStylists] = useState<Stylist[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [name, setName] = useState('');
  const [color, setColor] = useState('#e11d48');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  async function load() {
    const [sData, svData] = await Promise.all([
      getJson<{ stylists: Stylist[] }>(
        '/api/stylists',
        undefined,
        'Failed stylists',
      ),
      getJson<{ services: Service[] }>(
        '/api/services',
        undefined,
        'Failed services',
      ),
    ]);
    setStylists(sData.stylists);
    setServices(svData.services);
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
  }, []);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    await getJson(
      '/api/stylists',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, color, isActive: true }),
      },
      'Create failed',
    );
    setName('');
    await reload();
  }

  async function saveStylist(s: Stylist) {
    setError(null);
    try {
      await getJson(
        `/api/stylists/${s.id}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: s.name,
            color: s.color,
            isActive: s.isActive,
          }),
        },
        'Save failed',
      );
    } catch (e) {
      setError(toErrorMessage(e, 'Save failed'));
    }
  }

  async function saveServices(stylistId: string, serviceIds: string[]) {
    setError(null);
    try {
      await getJson(
        `/api/stylists/${stylistId}/services`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ serviceIds }),
        },
        'Assignment failed',
      );
      await reload();
    } catch (e) {
      setError(toErrorMessage(e, 'Assignment failed'));
    }
  }

  return (
    <main className="min-h-screen bg-zinc-50 px-6 py-10 text-zinc-900">
      <div className="mx-auto max-w-5xl">
        <div className="flex items-center justify-between">
          <h1 className="text-3xl font-bold">Stylists</h1>
          <Link href="/dashboard" className="text-sm text-rose-600 underline">
            Back to dashboard
          </Link>
        </div>
        {error && (
          <div className="mt-4">
            <ErrorState message={error} onRetry={() => void reload()} />
          </div>
        )}
        <form
          onSubmit={create}
          className="mt-6 flex flex-wrap gap-3 rounded-2xl bg-white p-4 ring-1 ring-zinc-200"
        >
          <input
            className="rounded border px-3 py-2"
            placeholder="Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
          <input
            className="h-10 w-16 rounded border px-1 py-1"
            type="color"
            value={color}
            onChange={(e) => setColor(e.target.value)}
          />
          <button className="rounded bg-rose-600 px-4 py-2 text-sm font-semibold text-white">
            Add stylist
          </button>
        </form>
        <div className="mt-6 space-y-4">
          {loading ? (
            <div className="rounded-xl bg-white p-4 ring-1 ring-zinc-200">
              <LoadingBlock label="Loading stylists" rows={4} />
            </div>
          ) : stylists.length === 0 ? (
            <EmptyState
              title="No stylists yet"
              description="Add a stylist with the form above, then assign the services they offer."
            />
          ) : (
            stylists.map((s) => {
              const selected = new Set(s.services.map((x) => x.service.id));
              return (
                <div
                  key={s.id}
                  className="rounded-xl bg-white p-4 ring-1 ring-zinc-200"
                >
                  <div className="flex flex-wrap gap-2 items-center">
                    <input
                      className="rounded border px-2 py-1"
                      value={s.name}
                      onChange={(e) =>
                        setStylists(
                          stylists.map((x) =>
                            x.id === s.id ? { ...x, name: e.target.value } : x,
                          ),
                        )
                      }
                    />
                    <input
                      className="h-9 w-14 rounded border"
                      type="color"
                      value={s.color}
                      onChange={(e) =>
                        setStylists(
                          stylists.map((x) =>
                            x.id === s.id ? { ...x, color: e.target.value } : x,
                          ),
                        )
                      }
                    />
                    <label className="text-sm">
                      <input
                        type="checkbox"
                        checked={s.isActive}
                        onChange={(e) =>
                          setStylists(
                            stylists.map((x) =>
                              x.id === s.id
                                ? { ...x, isActive: e.target.checked }
                                : x,
                            ),
                          )
                        }
                      />{' '}
                      active
                    </label>
                    <button
                      onClick={() => void saveStylist(s)}
                      className="rounded border px-2 py-1 text-sm"
                    >
                      Save
                    </button>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {services.map((svc) => {
                      const on = selected.has(svc.id);
                      return (
                        <button
                          key={svc.id}
                          onClick={() => {
                            const next = new Set(selected);
                            if (on) next.delete(svc.id);
                            else next.add(svc.id);
                            void saveServices(s.id, [...next]);
                          }}
                          className={`rounded-full border px-3 py-1 text-xs ${on ? 'bg-rose-50 border-rose-300 text-rose-700' : 'border-zinc-300 text-zinc-600'}`}
                        >
                          {svc.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </main>
  );
}

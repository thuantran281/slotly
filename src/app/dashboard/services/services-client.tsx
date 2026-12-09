'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { EmptyState, ErrorState, LoadingBlock } from '@/components/feedback';
import { getJson, toErrorMessage } from '@/lib/api-error';

type Service = {
  id: string;
  name: string;
  durationMin: number;
  bufferAfterMin: number;
  priceCents: number;
  isActive: boolean;
};

const empty = {
  name: '',
  durationMin: 30,
  bufferAfterMin: 10,
  priceCents: 0,
  isActive: true,
};

export function ServicesClient() {
  const [services, setServices] = useState<Service[]>([]);
  const [form, setForm] = useState(empty);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  async function load() {
    const data = await getJson<{ services: Service[] }>('/api/services');
    setServices(data.services);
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
      '/api/services',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      },
      'Create failed',
    );
    setForm(empty);
    await reload();
  }

  async function save(service: Service) {
    setError(null);
    await getJson(
      `/api/services/${service.id}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(service),
      },
      'Save failed',
    );
    await reload();
  }

  return (
    <main className="min-h-screen bg-zinc-50 px-6 py-10 text-zinc-900">
      <div className="mx-auto max-w-5xl">
        <div className="flex items-center justify-between">
          <h1 className="text-3xl font-bold">Services</h1>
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
          className="mt-6 grid gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-zinc-200 sm:grid-cols-5"
        >
          <input
            className="rounded border px-3 py-2 sm:col-span-2"
            placeholder="Name"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            required
          />
          <input
            className="rounded border px-3 py-2"
            type="number"
            min={1}
            placeholder="Duration"
            value={form.durationMin}
            onChange={(e) => setForm({ ...form, durationMin: +e.target.value })}
          />
          <input
            className="rounded border px-3 py-2"
            type="number"
            min={0}
            placeholder="Buffer"
            value={form.bufferAfterMin}
            onChange={(e) =>
              setForm({ ...form, bufferAfterMin: +e.target.value })
            }
          />
          <input
            className="rounded border px-3 py-2"
            type="number"
            min={0}
            placeholder="Price cents"
            value={form.priceCents}
            onChange={(e) => setForm({ ...form, priceCents: +e.target.value })}
          />
          <button className="rounded bg-rose-600 px-4 py-2 text-sm font-semibold text-white sm:col-span-5">
            Add service
          </button>
        </form>
        <div className="mt-6 space-y-3">
          {loading ? (
            <div className="rounded-xl bg-white p-4 ring-1 ring-zinc-200">
              <LoadingBlock label="Loading services" rows={4} />
            </div>
          ) : services.length === 0 ? (
            <EmptyState
              title="No services yet"
              description="Add your first service with the form above. Customers only see active services."
            />
          ) : (
            services.map((s) => (
              <div
                key={s.id}
                className="grid gap-2 rounded-xl bg-white p-4 ring-1 ring-zinc-200 sm:grid-cols-6"
              >
                <input
                  className="rounded border px-2 py-1 sm:col-span-2"
                  value={s.name}
                  onChange={(e) =>
                    setServices(
                      services.map((x) =>
                        x.id === s.id ? { ...x, name: e.target.value } : x,
                      ),
                    )
                  }
                />
                <input
                  className="rounded border px-2 py-1"
                  type="number"
                  value={s.durationMin}
                  onChange={(e) =>
                    setServices(
                      services.map((x) =>
                        x.id === s.id
                          ? { ...x, durationMin: +e.target.value }
                          : x,
                      ),
                    )
                  }
                />
                <input
                  className="rounded border px-2 py-1"
                  type="number"
                  value={s.bufferAfterMin}
                  onChange={(e) =>
                    setServices(
                      services.map((x) =>
                        x.id === s.id
                          ? { ...x, bufferAfterMin: +e.target.value }
                          : x,
                      ),
                    )
                  }
                />
                <input
                  className="rounded border px-2 py-1"
                  type="number"
                  value={s.priceCents}
                  onChange={(e) =>
                    setServices(
                      services.map((x) =>
                        x.id === s.id
                          ? { ...x, priceCents: +e.target.value }
                          : x,
                      ),
                    )
                  }
                />
                <div className="flex items-center gap-2">
                  <label className="text-sm">
                    <input
                      type="checkbox"
                      checked={s.isActive}
                      onChange={(e) =>
                        setServices(
                          services.map((x) =>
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
                    onClick={() => void save(s)}
                    className="rounded border px-2 py-1 text-sm"
                  >
                    Save
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </main>
  );
}

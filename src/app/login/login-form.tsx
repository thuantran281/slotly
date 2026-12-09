'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { getJson, toErrorMessage } from '@/lib/api-error';

export function LoginForm() {
  const router = useRouter();
  const search = useSearchParams();
  const next = search.get('next') || '/dashboard';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      await getJson<{ user: unknown }>(
        '/api/auth/login',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password }),
        },
        'Login failed',
      );
      router.push(next);
      router.refresh();
    } catch (err: unknown) {
      setError(toErrorMessage(err, 'Login failed'));
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-zinc-50 px-6 py-12 text-zinc-900">
      <div className="mx-auto max-w-md rounded-2xl bg-white p-8 shadow-sm ring-1 ring-zinc-200">
        <p className="text-sm font-semibold uppercase tracking-widest text-rose-600">
          Fade &amp; Co.
        </p>
        <h1 className="mt-3 text-3xl font-bold tracking-tight">Staff login</h1>
        <p className="mt-2 text-sm text-zinc-600">
          Sign in to manage bookings and schedules.
        </p>

        {error && (
          <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </div>
        )}

        <form className="mt-6 grid gap-4" onSubmit={submit}>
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
            <span className="font-medium text-zinc-700">Password</span>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 block w-full rounded-lg border border-zinc-300 px-3 py-2"
              autoComplete="current-password"
              required
            />
          </label>
          <button
            type="submit"
            disabled={loading}
            className="rounded-lg bg-rose-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
          >
            {loading ? 'Signing in...' : 'Sign in'}
          </button>
        </form>
        <p className="mt-4 text-xs text-zinc-500">
          Demo owner: owner@fadeandco.test / password123
        </p>
      </div>
    </main>
  );
}

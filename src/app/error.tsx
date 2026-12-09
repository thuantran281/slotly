'use client';

import Link from 'next/link';
import { useEffect } from 'react';

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-zinc-50 px-6 py-12 text-zinc-900">
      <div className="w-full max-w-xl rounded-2xl bg-white p-8 shadow-sm ring-1 ring-zinc-200">
        <p className="text-sm font-semibold uppercase tracking-widest text-rose-600">
          Slotly
        </p>
        <h1 className="mt-3 text-3xl font-bold tracking-tight">
          Something went wrong
        </h1>
        <p className="mt-3 text-zinc-600">
          The page couldn&apos;t load. This is usually temporary, so trying
          again may be all it takes.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={reset}
            className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-semibold text-white hover:bg-zinc-800"
          >
            Try again
          </button>
          <Link
            href="/"
            className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-semibold text-zinc-700 hover:bg-zinc-50"
          >
            Go home
          </Link>
        </div>
        {error.digest ? (
          <p className="mt-4 text-xs text-zinc-400">
            Reference: {error.digest}
          </p>
        ) : null}
      </div>
    </main>
  );
}

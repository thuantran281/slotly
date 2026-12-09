import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-zinc-50 px-6 py-12 text-zinc-900">
      <div className="w-full max-w-xl rounded-2xl bg-white p-8 text-center shadow-sm ring-1 ring-zinc-200">
        <p className="text-sm font-semibold uppercase tracking-widest text-rose-600">
          Slotly
        </p>
        <p className="mt-4 text-6xl font-bold tracking-tight text-zinc-300">
          404
        </p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight">
          We couldn&apos;t find that page
        </h1>
        <p className="mt-3 text-zinc-600">
          The link may be outdated, or the page may have moved. You can still
          book an appointment or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Link
            href="/book/fade-and-co"
            className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700"
          >
            Book an appointment
          </Link>
          <Link
            href="/"
            className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-semibold text-zinc-700 hover:bg-zinc-50"
          >
            Go home
          </Link>
        </div>
      </div>
    </main>
  );
}

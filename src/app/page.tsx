import Link from 'next/link';

export default function Home() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-zinc-50 px-6">
      <div className="max-w-xl text-center">
        <p className="text-sm font-semibold uppercase tracking-widest text-rose-600">
          Slotly
        </p>
        <h1 className="mt-4 text-5xl font-bold tracking-tight text-zinc-900">
          Online booking for salons
        </h1>
        <p className="mt-4 text-lg text-zinc-600">
          Use the booking link from your salon to schedule an appointment, or
          sign in to manage a salon dashboard.
        </p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Link
            href="/login"
            className="inline-flex rounded-lg bg-rose-600 px-6 py-3 text-sm font-semibold text-white hover:bg-rose-700"
          >
            Staff sign in
          </Link>
        </div>
      </div>
    </main>
  );
}

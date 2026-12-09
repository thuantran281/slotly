import Link from 'next/link';

export default function Home() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-zinc-50 px-6">
      <div className="max-w-xl text-center">
        <p className="text-sm font-semibold uppercase tracking-widest text-rose-600">
          Fade &amp; Co.
        </p>
        <h1 className="mt-4 text-5xl font-bold tracking-tight text-zinc-900">
          Slotly
        </h1>
        <p className="mt-4 text-lg text-zinc-600">
          Book a haircut, color, or trim with one of our stylists.
        </p>
        <div className="mt-8">
          <Link
            href="/book/fade-and-co"
            className="inline-flex rounded-lg bg-rose-600 px-6 py-3 text-sm font-semibold text-white hover:bg-rose-700"
          >
            Book an appointment
          </Link>
        </div>
      </div>
    </main>
  );
}

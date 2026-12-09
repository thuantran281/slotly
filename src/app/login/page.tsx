import { Suspense } from 'react';
import { LoginForm } from './login-form';
import { LoadingBlock } from '@/components/feedback';

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-zinc-50 px-6 py-12">
          <div className="mx-auto max-w-md rounded-2xl bg-white p-8 shadow-sm ring-1 ring-zinc-200">
            <LoadingBlock label="Loading sign in" rows={3} />
          </div>
        </main>
      }
    >
      <LoginForm />
    </Suspense>
  );
}

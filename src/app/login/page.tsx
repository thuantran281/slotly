import { Suspense } from "react";
import { LoginForm } from "./login-form";

export default function LoginPage() {
  return (
    <Suspense fallback={<main className="min-h-screen bg-zinc-50 px-6 py-12"><div className="mx-auto max-w-md text-zinc-600">Loading...</div></main>}>
      <LoginForm />
    </Suspense>
  );
}
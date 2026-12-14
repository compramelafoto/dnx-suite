import type { Metadata } from "next";

export const metadata: Metadata = { title: "Mudanza", robots: { index: false, follow: false } };

export default function SinAcceso() {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-neutral-100 p-6 text-center">
      <div className="max-w-sm rounded-3xl bg-white p-8 shadow-sm">
        <p className="mb-3 text-5xl">🔒</p>
        <h1 className="mb-2 text-2xl font-black">Este enlace ya no sirve</h1>
        <p className="text-lg text-neutral-600">Pedile a quien te lo mandó un enlace nuevo.</p>
      </div>
    </main>
  );
}

import { Link } from "react-router-dom";

export function NotFoundPage() {
  return (
    <section className="mx-auto max-w-lg rounded-xl border border-navy-700 bg-navy-900 p-8 text-center">
      <p className="font-mono text-xs uppercase tracking-widest text-cyan-400">404</p>
      <h1 className="mt-2 text-2xl font-semibold text-white">Page not found</h1>
      <p className="mt-2 text-sm text-slate-400">
        The requested route does not exist in DHUNDHGUARD.
      </p>
      <div className="mt-6 flex justify-center gap-3">
        <Link
          to="/"
          className="inline-flex items-center rounded-lg border border-navy-700 bg-navy-850 px-4 py-2 text-sm font-medium text-slate-200 hover:text-white"
        >
          Home
        </Link>
        <Link
          to="/dashboard"
          className="inline-flex items-center rounded-lg bg-cyan-500 px-4 py-2 text-sm font-semibold text-navy-950 hover:bg-cyan-400"
        >
          Open Dashboard
        </Link>
      </div>
    </section>
  );
}

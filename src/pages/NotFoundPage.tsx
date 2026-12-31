import { Link } from 'react-router-dom';

/** Branded fallback for unmatched public routes. */
export default function NotFoundPage() {
  return (
    <main className="min-h-screen bg-vailo-surface text-vailo-dark flex items-center justify-center px-6 py-16">
      <div className="w-full max-w-lg rounded-[1.75rem] bg-white p-8 text-center shadow-[0_28px_60px_-28px_rgba(5,31,38,0.28)] ring-1 ring-vailo-dark/8 sm:p-10">
        <img src="/vailoLogo.png" alt="Vailo" className="mx-auto h-10 w-auto" />
        <p className="mt-6 text-xs font-extrabold uppercase tracking-[0.18em] text-vailo-teal">
          Page not found
        </p>
        <h1 className="mt-3 font-luxury text-3xl font-medium tracking-tight sm:text-4xl">
          This page is not on Vailo.
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-vailo-dark/65 sm:text-base">
          The link may be mistyped, or the page may have moved. Go back to the homepage or open a
          guest portal from your stay link.
        </p>
        <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-2xl bg-vailo-teal px-5 py-3 text-sm font-extrabold text-white shadow-lg shadow-vailo-teal/20 hover:bg-vailo-teal-hover"
          >
            Home
          </Link>
          <Link
            to="/contact"
            className="inline-flex items-center justify-center rounded-2xl border border-vailo-dark/10 bg-white px-5 py-3 text-sm font-extrabold text-vailo-dark hover:bg-vailo-surface"
          >
            Contact
          </Link>
        </div>
      </div>
    </main>
  );
}

import type { ReactNode } from 'react';

// Optional hero photograph. Drop a file named relief-hero.webp (or .jpg/.jpeg/.png) into src/assets/hero/ and it is
// used automatically; nothing is requested when the file does not exist. Until then a neutral, abstract placeholder
// is drawn. No stock or generated image is substituted.
const photos = import.meta.glob('../assets/hero/relief-hero.{webp,jpg,jpeg,png}', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const HERO_PHOTO: string | undefined = Object.values(photos)[0];

function Placeholder() {
  return (
    <div aria-hidden className="absolute inset-0 bg-frost-950">
      <div className="absolute inset-0 bg-[radial-gradient(560px_300px_at_82%_30%,rgb(22_125_120/0.35),transparent_70%),radial-gradient(420px_240px_at_96%_100%,rgb(216_139_101/0.22),transparent_70%)]" />
      <svg viewBox="0 0 800 340" preserveAspectRatio="xMaxYMid slice" className="absolute inset-y-0 right-0 h-full w-full max-w-[56rem] text-white">
        <g fill="none" stroke="currentColor" strokeLinecap="round">
          <path d="M40 290 C 200 300, 260 160, 420 190 S 640 60, 780 90" strokeOpacity="0.28" strokeWidth="2" strokeDasharray="2 9" />
          <path d="M120 330 C 280 260, 340 300, 480 250 S 700 230, 800 170" strokeOpacity="0.14" strokeWidth="2" strokeDasharray="2 9" />
          <path d="M0 120 C 120 100, 220 40, 360 70" strokeOpacity="0.1" strokeWidth="2" strokeDasharray="2 9" />
        </g>
        <g fill="currentColor">
          <circle cx="420" cy="190" r="5" fillOpacity="0.55" />
          <circle cx="640" cy="105" r="5" fillOpacity="0.55" />
          <circle cx="780" cy="90" r="6" className="text-terra-500" fillOpacity="0.9" />
          <circle cx="780" cy="90" r="16" className="text-terra-500" fillOpacity="0.18" />
          <circle cx="40" cy="290" r="4" fillOpacity="0.4" />
        </g>
      </svg>
    </div>
  );
}

/** Cinematic dashboard banner. The overlay keeps text readable on the left and leaves the right side (the subject of any photo) clear. */
export function Hero({ eyebrow, title, text, status, actions }: { eyebrow: string; title: string; text: string; status?: ReactNode; actions?: ReactNode }) {
  return (
    <section aria-labelledby="hero-title" className="relative isolate overflow-hidden rounded-3xl bg-frost-950 text-white shadow-lift">
      {HERO_PHOTO ? <img src={HERO_PHOTO} alt="" className="absolute inset-0 h-full w-full object-cover object-[72%_50%]" /> : <Placeholder />}
      <div aria-hidden className="absolute inset-0 bg-gradient-to-r from-frost-950/95 via-frost-950/70 to-frost-950/10 max-sm:from-frost-950/90 max-sm:via-frost-950/80 max-sm:to-frost-950/50" />
      <div className="relative flex min-h-[300px] flex-col justify-between gap-8 p-6 sm:p-8 lg:min-h-[340px] lg:p-10">
        <div className="flex items-start justify-between gap-4">
          <p className="eyebrow text-terra-500">{eyebrow}</p>
          {actions}
        </div>
        <div className="max-w-xl">
          <h1 id="hero-title" className="text-3xl font-bold leading-tight tracking-tight sm:text-4xl lg:text-[2.6rem]">{title}</h1>
          <p className="mt-3 max-w-md text-sm leading-relaxed text-ice-300 sm:text-base">{text}</p>
        </div>
        {status && <div className="flex flex-wrap items-center gap-2 text-xs font-medium sm:text-sm">{status}</div>}
      </div>
    </section>
  );
}

export function HeroChip({ tone = 'neutral', children }: { tone?: 'neutral' | 'good' | 'warn'; children: ReactNode }) {
  const t = tone === 'good' ? 'bg-emerald-600/25 text-emerald-100 ring-emerald-400/40' : tone === 'warn' ? 'bg-amber-500/20 text-amber-100 ring-amber-500/40' : 'bg-white/10 text-white ring-white/25';
  return <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 ring-1 ring-inset ${t}`}>{children}</span>;
}

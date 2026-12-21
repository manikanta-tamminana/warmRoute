import type { Category } from '@warmroute/shared';

/** Inline stroke icons (24px grid). Decorative only: every use sits next to visible text. */
const PATHS = {
  dashboard: 'M4 4h7v9H4zM13 4h7v5h-7zM13 11h7v9h-7zM4 15h7v5H4z',
  box: 'M3 7.5 12 3l9 4.5v9L12 21l-9-4.5zM3 7.5 12 12l9-4.5M12 12v9',
  home: 'M3 11 12 4l9 7M5 10v10h14V10M10 20v-6h4v6',
  clipboard: 'M9 4h6v3H9zM9 5H5v16h14V5h-4M8 12h8M8 16h5',
  split: 'M4 12h4c4 0 4-6 8-6h4M8 12c4 0 4 6 8 6h4M17 3l3 3-3 3M17 15l3 3-3 3',
  truck: 'M3 6h11v10H3zM14 9h4l3 3v4h-7M7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  hand: 'M12 20s-8-4.5-8-10.5A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 8 2.500C20 15.500 12 20 12 20z',
  users: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21c0-4 3-6 7-6s7 2 7 6M16 3.5a4 4 0 0 1 0 7.500M18 15c2.500.7 4 2.700 4 6',
  check: 'M5 12.500 10 17.500 19 7',
  alert: 'M12 3 22 20H2zM12 10v4M12 17.500v.01',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v6M12 7.500v.01',
  close: 'M6 6l12 12M18 6 6 18',
  menu: 'M4 7h16M4 12h16M4 17h16',
  refresh: 'M20 11a8 8 0 0 0-14-5L4 8M4 3v5h5M4 13a8 8 0 0 0 14 5l2-2M20 21v-5h-5',
  inbox: 'M4 5h16l1 9v5H3v-5zM3 14h5l1.500 3h5l1.500-3h5',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2',
  pin: 'M12 21s7-6 7-11a7 7 0 0 0-14 0c0 5 7 11 7 11zM12 12a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5z',
  plus: 'M12 5v14M5 12h14',
  lock: 'M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4',
  food: 'M5 3v7a3 3 0 0 0 6 0V3M8 3v18M19 3c-3 1-4 5-4 9h4v9',
  water: 'M12 3s7 7.500 7 12a7 7 0 0 1-14 0c0-4.500 7-12 7-12z',
  clothing: 'M8 3 3 7l3 4 2-1v11h8V10l2 1 3-4-5-4c-1 3-7 3-8 0z',
  bed: 'M3 19V5M3 15h18v4M3 11h18v4M7 11V8h5v3',
  flame: 'M12 3c1 4 6 6 6 11a6 6 0 0 1-12 0c0-2 1-4 2-5 0 2 1 3 2 3 0-3 0-6 2-9z',
  gift: 'M20 12v9H4v-9M2 7h20v5H2zM12 21V7M12 7H8a2.500 2.500 0 1 1 0-5c3 0 4 5 4 5zM12 7h4a2.500 2.500 0 1 0 0-5c-3 0-4 5-4 5z',
  activity: 'M3 12h4l3-8 4 16 3-8h4',
  chevron: 'M9 6l6 6-6 6',
  history: 'M3 12a9 9 0 1 0 3-6.700L3 8M3 3v5h5M12 7v5l3 2',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 3.500-6 8-6s8 2 8 6',
  hygiene: 'M9 3h6M12 3v4M8 7h8l1 4v10H7V11zM10 15h4',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, className = 'h-4 w-4' }: { name: IconName; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className}`} aria-hidden="true" focusable="false">
      <path d={PATHS[name]} />
    </svg>
  );
}

export const CATEGORY_ICONS: Record<Category, IconName> = {
  FOOD: 'food',
  DRINKING_WATER: 'water',
  CLOTHING: 'clothing',
  BLANKETS_BEDDING: 'bed',
  HEATING_SUPPLIES: 'flame',
  HYGIENE_SANITATION: 'hygiene',
};

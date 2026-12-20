/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ice: { 50: '#f4f8fb', 100: '#e6f0f8', 200: '#cfe0ee', 300: '#9fc4e0' },
        frost: { 500: '#2b6a9e', 600: '#1f5a8a', 700: '#184a73', 800: '#133b5c', 900: '#0e2c47', 950: '#091f33' },
        amber: { 50: '#fff8e6', 100: '#feefc3', 500: '#e08a00', 700: '#8a5200' },
      },
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
      },
      boxShadow: {
        card: '0 1px 2px rgb(14 44 71 / 0.05), 0 4px 16px -6px rgb(14 44 71 / 0.10)',
        lift: '0 2px 4px rgb(14 44 71 / 0.06), 0 14px 30px -12px rgb(14 44 71 / 0.22)',
      },
      // Entrance animations use fill-mode "backwards" so no transform lingers after they finish.
      keyframes: {
        rise: { from: { opacity: '0', transform: 'translateY(8px)' } },
        pop: { from: { opacity: '0', transform: 'scale(0.96)' } },
        slide: { from: { opacity: '0', transform: 'translateX(24px)' } },
        grow: { from: { transform: 'scaleX(0)' } },
        // 119.4 is the circumference of the score ring (r = 19), so it sweeps in from empty.
        ring: { from: { strokeDashoffset: '119.4' } },
      },
      animation: {
        rise: 'rise 0.35s cubic-bezier(0.22,1,0.36,1) backwards',
        pop: 'pop 0.22s cubic-bezier(0.22,1,0.36,1) backwards',
        slide: 'slide 0.28s cubic-bezier(0.22,1,0.36,1) backwards',
        grow: 'grow 0.7s cubic-bezier(0.22,1,0.36,1) backwards',
        ring: 'ring 0.9s cubic-bezier(0.22,1,0.36,1) backwards',
      },
    },
  },
  plugins: [],
};

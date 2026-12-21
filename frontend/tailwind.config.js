/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      // Arctic Command palette (primary) with Warmth & Relief accents (forest green, terracotta, cream).
      // Token names are kept from the earlier theme so every component picks up the new look.
      colors: {
        ice: { 50: '#F5F7FA', 100: '#E6F0EE', 200: '#E7ECEF', 300: '#CBD5DB' },
        frost: { 500: '#1E9A93', 600: '#167D78', 700: '#116863', 800: '#0E5450', 900: '#182B3A', 950: '#142536' },
        amber: { 50: '#FFF7E8', 100: '#FBEBCB', 500: '#E9A23B', 700: '#8A5300' },
        terra: { 50: '#FCF3EE', 100: '#F8E8DE', 500: '#D88B65', 600: '#C4734B', 700: '#9A5230' },
        cream: { 50: '#FBF8F3', 100: '#F6F0E6' },
        emerald: { 50: '#F0F7F2', 100: '#E1EEE5', 300: '#B2CFBB', 400: '#6FA383', 500: '#5C9370', 600: '#477A59', 700: '#3A6649', 800: '#2E5139', 900: '#213B29' },
        red: { 50: '#FDF1F0', 100: '#FBE0DE', 300: '#F0B0AC', 600: '#D95C55', 700: '#BF433D', 800: '#9F3530', 900: '#7B2A26' },
      },
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
      },
      boxShadow: {
        card: '0 1px 2px rgb(24 43 58 / 0.04), 0 4px 16px -8px rgb(24 43 58 / 0.10)',
        lift: '0 2px 4px rgb(24 43 58 / 0.05), 0 14px 30px -14px rgb(24 43 58 / 0.22)',
      },
      // Entrance animations use fill-mode "backwards" so no transform lingers after they finish.
      keyframes: {
        rise: { from: { opacity: '0', transform: 'translateY(8px)' } },
        pop: { from: { opacity: '0', transform: 'scale(0.96)' } },
        slide: { from: { opacity: '0', transform: 'translateX(24px)' } },
        drawer: { from: { transform: 'translateX(-100%)' } },
        grow: { from: { transform: 'scaleX(0)' } },
        // 119.4 is the circumference of the score ring (r = 19), so it sweeps in from empty.
        ring: { from: { strokeDashoffset: '119.4' } },
      },
      animation: {
        rise: 'rise 0.35s cubic-bezier(0.22,1,0.36,1) backwards',
        pop: 'pop 0.22s cubic-bezier(0.22,1,0.36,1) backwards',
        slide: 'slide 0.28s cubic-bezier(0.22,1,0.36,1) backwards',
        drawer: 'drawer 0.25s cubic-bezier(0.22,1,0.36,1) backwards',
        grow: 'grow 0.7s cubic-bezier(0.22,1,0.36,1) backwards',
        ring: 'ring 0.9s cubic-bezier(0.22,1,0.36,1) backwards',
      },
    },
  },
  plugins: [],
};

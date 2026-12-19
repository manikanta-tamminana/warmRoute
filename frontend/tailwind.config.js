/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ice: { 50: '#f1f7fb', 100: '#e1eef7', 200: '#c3dcee', 300: '#97c1df' },
        frost: { 500: '#2b6a9e', 600: '#1f5a8a', 700: '#184a73', 800: '#133b5c', 900: '#0e2c47' },
        amber: { 50: '#fff8e6', 100: '#feefc3', 500: '#e08a00', 700: '#8a5200' },
      },
    },
  },
  plugins: [],
};

import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// /v1 is proxied to the local backend (port 3000) so no CORS is needed in dev.
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { '/v1': 'http://localhost:3000' } },
  preview: { proxy: { '/v1': 'http://localhost:3000' } },
});

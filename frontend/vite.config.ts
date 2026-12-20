import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// /v1 is proxied to the local backend so no CORS is needed in dev. Default port 3000; set API_PORT (the same variable
// infra/scripts/sam-local.sh reads) when 3000 is taken, e.g. API_PORT=3001.
const api = `http://localhost:${process.env.API_PORT ?? 3000}`;
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { '/v1': api } },
  preview: { proxy: { '/v1': api } },
});

import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Keep the browser's own host: the API builds the Google sign-in return address from it.
const api = { target: 'http://127.0.0.1:3001', changeOrigin: false };

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    proxy: {
      '/api': api,
      '/uploads': api,
    },
  },
});

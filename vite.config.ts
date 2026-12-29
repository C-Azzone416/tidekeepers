import { defineConfig } from 'vite';

// Local development only: both servers bind to loopback, never the network.
// strictPort makes a busy port an error instead of silently moving elsewhere.
export default defineConfig({
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  preview: { host: '127.0.0.1', port: 4173, strictPort: true },
});

import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // `cargo run -p server` in another terminal makes online lobbies work in development.
  server: { proxy: { '/ws': { target: 'ws://localhost:8080', ws: true } } },
});

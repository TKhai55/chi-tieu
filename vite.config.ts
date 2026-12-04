/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Firebase (sign-in + sync) is its own chunk, loaded only for signed-in users.
  build: { chunkSizeWarningLimit: 800 },
  test: {
    environment: 'node',
  },
});

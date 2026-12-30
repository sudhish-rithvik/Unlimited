import { defineConfig } from 'vite'

export default defineConfig({
  build: { chunkSizeWarningLimit: 3500, rolldownOptions: { input: { game: 'index.html', prototype: 'prototype.html' } } },
})

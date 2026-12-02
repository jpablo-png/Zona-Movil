const { defineConfig } = require('vite');

module.exports = defineConfig({
  root: 'frontend',
  base: '/',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false
  }
});

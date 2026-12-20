import { defineConfig } from 'vite';

// GitHub Pages serves this project from /<repository-name>/.
// Keep the base path explicit so built asset URLs work on the project site.
export default defineConfig({
  base: '/first/',
});

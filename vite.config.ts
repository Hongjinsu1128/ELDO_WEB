import { defineConfig } from 'vite';

// Desktop builds use relative asset paths so Electron can load the app from file://.
// Web builds keep the GitHub Pages repository base path.
export default defineConfig(({ mode }) => ({
  base: mode === 'desktop' ? './' : '/ELDO_WEB/',
}));

import { defineConfig } from 'vite';
import { builtinModules } from 'module';

// Get dependencies from package.json
const pkg = require('./package.json');
const dependencies = Object.keys(pkg.dependencies || {});

export default defineConfig({
  build: {
    rollupOptions: {
      external: [
        'electron',
        // Node.js built-in modules
        ...builtinModules,
        ...builtinModules.map((m) => `node:${m}`),
        // All dependencies - they'll be loaded from node_modules
        ...dependencies,
      ],
    },
  },
});

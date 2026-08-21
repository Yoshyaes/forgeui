import type { ForgeConfig } from '@electron-forge/shared-types';
import { VitePlugin } from '@electron-forge/plugin-vite';
import path from 'path';
import fs from 'fs';

const config: ForgeConfig = {
  outDir: './dist-app',
  packagerConfig: {
    asar: false,
    name: 'ForgeUI',
    overwrite: true,
    prune: false,
  },
  // The only native module is `canvas`, a test-only devDependency (jsdom pixel tests). The
  // Electron app never loads it, and rebuilding it from source needs GTK/cairo headers that
  // aren't installed (node-gyp fails with "Cannot open include file: 'cairo.h'"). An empty
  // onlyModules allowlist tells @electron/rebuild to skip every native module so `npm start`
  // doesn't block on that build.
  rebuildConfig: {
    onlyModules: [],
  },
  hooks: {
    postPackage: async (config, options) => {
      // Copy node_modules to packaged app
      const appPath = path.join(options.outputPaths[0], 'resources', 'app');
      const srcNodeModules = path.join(process.cwd(), 'node_modules');
      const destNodeModules = path.join(appPath, 'node_modules');

      console.log('Copying node_modules to packaged app...');

      // Dependencies needed at runtime
      const runtimeDeps = [
        'openai',
        'replicate',
        '@anthropic-ai',  // Scoped package folder
        'uuid',
        // Transitive dependencies
        'agentkeepalive',
        'form-data-encoder',
        'formdata-node',
        'node-fetch',
        'web-streams-polyfill',
        'json-schema-to-ts',
      ];

      if (!fs.existsSync(destNodeModules)) {
        fs.mkdirSync(destNodeModules, { recursive: true });
      }

      const copyDir = (src: string, dest: string) => {
        if (!fs.existsSync(src)) return;
        if (!fs.existsSync(dest)) {
          fs.mkdirSync(dest, { recursive: true });
        }
        const entries = fs.readdirSync(src, { withFileTypes: true });
        for (const entry of entries) {
          const srcPath = path.join(src, entry.name);
          const destPath = path.join(dest, entry.name);
          if (entry.isDirectory()) {
            copyDir(srcPath, destPath);
          } else {
            fs.copyFileSync(srcPath, destPath);
          }
        }
      };

      for (const dep of runtimeDeps) {
        const srcDep = path.join(srcNodeModules, dep);
        const destDep = path.join(destNodeModules, dep);
        if (fs.existsSync(srcDep)) {
          console.log(`  Copying ${dep}...`);
          copyDir(srcDep, destDep);
        }
      }

      console.log('node_modules copied successfully!');
    },
  },
  makers: [
    {
      name: '@electron-forge/maker-squirrel',
      config: {},
    },
    {
      name: '@electron-forge/maker-zip',
      platforms: ['darwin'],
    },
  ],
  plugins: [
    new VitePlugin({
      build: [
        {
          entry: 'src/main.ts',
          config: 'vite.main.config.ts',
          target: 'main',
        },
        {
          entry: 'src/preload.ts',
          config: 'vite.preload.config.ts',
          target: 'preload',
        },
      ],
      renderer: [
        {
          name: 'main_window',
          config: 'vite.renderer.config.ts',
        },
      ],
    }),
  ],
};

export default config;

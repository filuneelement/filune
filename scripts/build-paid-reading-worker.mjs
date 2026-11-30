import { build } from 'vite'

await build({
  configFile: false,
  publicDir: false,
  ssr: { target: 'webworker', noExternal: true },
  build: {
    ssr: 'src/server/worker.ts',
    outDir: 'dist',
    emptyOutDir: false,
    rollupOptions: { output: { entryFileNames: '_worker.js', inlineDynamicImports: true } },
  },
})

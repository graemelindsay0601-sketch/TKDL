import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";
import runtimeErrorOverlay from "@replit/vite-plugin-runtime-error-modal";

const rawPort = process.env.PORT;
const port = rawPort ? Number(rawPort) : 3000;

const basePath = process.env.BASE_PATH ?? "/";

export default defineConfig({
  base: basePath,
  plugins: [
    react(),
    tailwindcss(),
    ...(process.env.NODE_ENV !== "production" && process.env.REPL_ID !== undefined
      ? [
          runtimeErrorOverlay(),
          await import("@replit/vite-plugin-cartographer").then((m) =>
            m.cartographer({
              root: path.resolve(import.meta.dirname, ".."),
            }),
          ),
          await import("@replit/vite-plugin-dev-banner").then((m) =>
            m.devBanner(),
          ),
        ]
      : []),
  ],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
    },
    dedupe: ["react", "react-dom"],
  },
  root: path.resolve(import.meta.dirname),
  build: {
    outDir: path.resolve(import.meta.dirname, "dist/public"),
    emptyOutDir: true,
    // Gzip size reporting is diagnostic only; its extra pass can exhaust
    // memory after the bundles are already emitted on small build runners.
    reportCompressedSize: false,
    rollupOptions: {
      external: [],
      output: {
        // Bandwidth: the core libraries get their own file. Its name (content hash) stays the same
        // across our deploys, so phones keep it cached instead of re-downloading it after every
        // deploy. Only libraries every page needs: big lazily loaded ones (three.js etc.) stay lazy.
        manualChunks(id) {
          if (/[\\/]node_modules[\\/](react|react-dom|scheduler|wouter|@tanstack[\\/]react-query|@tanstack[\\/]query-core|regexparam|use-sync-external-store)[\\/]/.test(id)) return "vendor-core";
          return undefined;
        },
      },
    },
  },
  server: {
    port,
    strictPort: true,
    host: "0.0.0.0",
    allowedHosts: true,
    proxy: {
      "/api": {
        target: `http://127.0.0.1:${process.env.TKDL_API_PORT ?? "18081"}`,
        changeOrigin: false,
        ws: true,
      },
    },
    fs: {
      strict: true,
    },
  },
  preview: {
    port,
    host: "0.0.0.0",
    allowedHosts: true,
  },
});

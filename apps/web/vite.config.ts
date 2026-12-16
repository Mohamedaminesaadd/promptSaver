/// <reference types="vitest/config" />
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

const webDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(webDir, "../..");
const { version } = JSON.parse(readFileSync(path.join(webDir, "package.json"), "utf8")) as {
  version: string;
};

export default defineConfig(({ mode }) => {
  // The repository-root .env is shared with the API and Docker Compose. Only VITE_*
  // variables reach the browser bundle; the rest is read here for dev-server settings.
  const env = loadEnv(mode, repoRoot, "");
  const apiPort = Number(env.API_PORT ?? "8000");
  const webPort = Number(env.WEB_DEV_PORT ?? "5173");

  return {
    envDir: repoRoot,
    define: { __APP_VERSION__: JSON.stringify(version) },
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: { "@": path.resolve(webDir, "src") },
    },
    server: {
      host: "127.0.0.1",
      port: webPort,
      strictPort: true,
      proxy: {
        "/api": {
          target: `http://127.0.0.1:${String(apiPort)}`,
          changeOrigin: false,
          xfwd: true,
        },
      },
    },
    preview: {
      host: "127.0.0.1",
      port: 4173,
    },
    build: {
      sourcemap: true,
      rolldownOptions: {
        output: {
          // Long-lived vendor chunks: framework code changes far less often than the app.
          codeSplitting: {
            groups: [
              {
                name: "react",
                test: /node_modules[\\/](react|react-dom|scheduler|react-router)[\\/]/,
                priority: 2,
              },
              { name: "vendor", test: /node_modules[\\/]/, priority: 1 },
            ],
          },
        },
      },
    },
    test: {
      environment: "jsdom",
      setupFiles: ["./src/test/setup.ts"],
      include: ["src/**/*.test.{ts,tsx}"],
      restoreMocks: true,
      // Stylesheets stay unprocessed in tests, except `?raw` imports (the token checks).
      css: { include: [/\.css\?raw$/] },
      unstubGlobals: true,
    },
  };
});

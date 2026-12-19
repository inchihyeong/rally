import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";

const required = [
  "VITE_SUPABASE_URL",
  "VITE_SUPABASE_ANON_KEY",
  "VITE_VAPID_PUBLIC",
];

export default defineConfig({
  envDir: fileURLToPath(new URL("../", import.meta.url)),
  build: { outDir: "../dist", emptyOutDir: true },
  plugins: [
    {
      name: "rally-production-env",
      apply: "build",
      configResolved({ env }) {
        const missing = required.filter((name) => !env[name]?.trim());
        if (missing.length) {
          throw new Error(`필수 환경 변수 누락: ${missing.join(", ")}`);
        }
      },
    },
  ],
});

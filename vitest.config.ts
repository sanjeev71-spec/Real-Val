import { defineConfig, loadEnv } from "vite";
import { configDefaults } from "vitest/config";
import { fileURLToPath } from "node:url";

// Tests run as the company named in .env.local (NEXT_PUBLIC_COMPANY), like the app does.
// Only that one key is read: database settings are never loaded into tests.
// Test files run one at a time: some open the local PGlite folder (./.pglite), which allows one user at a time.
const company = process.env.NEXT_PUBLIC_COMPANY ?? loadEnv("development", process.cwd(), "NEXT_PUBLIC_COMPANY").NEXT_PUBLIC_COMPANY;

export default {
  ...defineConfig({ resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } } }),
  test: { include: ["tests/**/*.test.ts"], testTimeout: 30000, fileParallelism: false, exclude: configDefaults.exclude, env: company ? { NEXT_PUBLIC_COMPANY: company } : {} },
};

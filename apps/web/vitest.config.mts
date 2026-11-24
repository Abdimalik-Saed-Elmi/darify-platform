import path from "path";
import { defineConfig } from "vitest/config";

// brief 9 AS: unit tests for pure lib code and server-rendered PDF templates (R6-D-3).
export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname) } },
  esbuild: { jsx: "automatic" },
  test: { include: ["lib/**/*.test.{ts,tsx}", "components/**/*.test.{ts,tsx}"], environment: "node" },
});

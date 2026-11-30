import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const pkgs = ["core", "graph", "search", "variables", "datasets", "render", "workspace", "cli", "server"];

export default defineConfig({
  resolve: {
    alias: Object.fromEntries(
      pkgs.map((p) => [`@gnote/${p}`, fileURLToPath(new URL(`./packages/${p}/src/index.ts`, import.meta.url))]),
    ),
  },
  test: {
    include: ["packages/*/test/**/*.test.ts"],
  },
});

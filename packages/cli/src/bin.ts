#!/usr/bin/env node
import { buildCli } from "./index.js";

buildCli()
  .parseAsync(process.argv)
  .catch((e: unknown) => {
    process.stderr.write(`gnote: ${e instanceof Error ? e.message : String(e)}\n`);
    process.exit(1);
  });

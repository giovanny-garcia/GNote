import { cp, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { createServer } from "@gnote/server";
import { Workspace } from "@gnote/workspace";
import { createServer as createViteServer } from "vite";

const root = fileURLToPath(new URL("..", import.meta.url));
const { values } = parseArgs({ options: { vault: { type: "string" } } });
const sandbox = path.join(root, ".gnote-dev", "vault");
const vault = values.vault === undefined ? sandbox : path.resolve(values.vault);

if (values.vault === undefined) {
  if (!existsSync(sandbox)) {
    await cp(path.join(root, "examples", "vault"), sandbox, { recursive: true, force: false });
  }
} else {
  await mkdir(vault, { recursive: true });
}

const workspace = await Workspace.open(vault);
const unwatch = workspace.watch();
const api = await createServer(workspace);
let web: Awaited<ReturnType<typeof createViteServer>> | undefined;

async function close() {
  unwatch();
  api.server.closeAllConnections();
  await Promise.all([web?.close(), api.close()]);
}

try {
  const apiUrl = await api.listen({ host: "127.0.0.1", port: 0 });
  web = await createViteServer({
    root: path.join(root, "packages", "web"),
    server: {
      host: "127.0.0.1",
      strictPort: true,
      proxy: { "/api": apiUrl },
    },
  });
  await web.listen();
  console.log(`\nGNote development vault: ${vault}`);
  web.printUrls();
} catch (error) {
  await close();
  throw error;
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    void close().then(() => process.exit(0));
  });
}

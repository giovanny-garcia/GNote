// Bundled to a single server-bundle.cjs for the packaged app — the whole
// server + workspace dependency graph becomes one file so electron-builder
// never has to reason about workspace symlinks or nested node_modules.
import { createServer } from "@gnote/server";
import { Workspace } from "@gnote/workspace";

export interface DesktopServerOptions {
  vault: string;
  webRoot: string;
  port: number;
}

export async function startServer({ vault, webRoot, port }: DesktopServerOptions) {
  const ws = await Workspace.open(vault);
  ws.watch();
  await ws.scan().catch(() => undefined); // petal roots come from .gnote/settings.json
  const app = await createServer(ws, {
    webRoot,
    openWorkspace: async (root) => {
      const next = await Workspace.open(root);
      next.watch();
      return next;
    },
  });
  await app.listen({ port, host: "127.0.0.1" });
  const address = app.server.address();
  return { app, ws, port: typeof address === "object" && address ? address.port : port };
}

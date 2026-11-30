import { useMemo, useState, type DragEvent } from "react";
import { api } from "../api";
import { Icon } from "../icons";
import { activeTab, open, patch, retarget, toggleExpanded, useLayout } from "../store";
import { attempt, createNote, useVault } from "../vault";
import { showMenu } from "./Menu";
import { promptText } from "./Prompt";

interface Node { kind: "folder" | "note" | "file"; path: string; name: string; id?: string; title?: string; children: Node[] }

const base = (p: string) => p.slice(p.lastIndexOf("/") + 1);
const parent = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
const join = (folder: string, name: string) => (folder ? `${folder}/${name}` : name);

export function FileExplorer() {
  const { tree } = useVault();
  const layout = useLayout();
  const cur = activeTab(layout).view;
  const activePath = cur.type === "note" ? tree.notes.find((n) => n.id === cur.id)?.path : cur.type === "file" ? cur.path : undefined;
  const [dropTarget, setDropTarget] = useState<string>();

  const root = useMemo(() => {
    const folders = new Map<string, Node>([["", { kind: "folder", path: "", name: "", children: [] }]]);
    const folder = (p: string): Node => {
      const hit = folders.get(p);
      if (hit) return hit;
      const n: Node = { kind: "folder", path: p, name: base(p), children: [] };
      folders.set(p, n);
      folder(parent(p)).children.push(n);
      return n;
    };
    for (const f of tree.folders) folder(f);
    for (const n of tree.notes) folder(parent(n.path)).children.push({ kind: "note", path: n.path, name: base(n.path).replace(/\.md$/i, ""), id: n.id, title: n.title, children: [] });
    for (const f of tree.files) folder(parent(f)).children.push({ kind: "file", path: f, name: base(f), children: [] });
    const sort = (n: Node) => {
      n.children.sort((a, b) => (a.kind === "folder") !== (b.kind === "folder") ? (a.kind === "folder" ? -1 : 1) : a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }));
      n.children.forEach(sort);
    };
    sort(folders.get("")!);
    return folders.get("")!;
  }, [tree]);

  const moveInto = async (folder: string, e: DragEvent) => {
    setDropTarget(undefined);
    const files = [...e.dataTransfer.files];
    if (files.length) {
      for (const f of files) await attempt(() => api.upload(f, folder));
      return;
    }
    const from = e.dataTransfer.getData("text/x-gnote-path");
    if (!from || parent(from) === folder || folder === from || folder.startsWith(`${from}/`)) return;
    const note = tree.notes.find((n) => n.path === from);
    if (note) await attempt(() => api.moveNote(note.id, folder));
    else {
      const res = await attempt(() => api.movePath(from, join(folder, base(from))));
      if (res) retarget((v) => (v.type === "file" && v.path === from ? { type: "file", path: res.path } : null));
    }
  };
  const newFolder = async (inFolder: string) => {
    const name = await promptText("New folder", "", "Folder name");
    if (!name) return;
    const path = join(inFolder, name.replace(/^\/+|\/+$/g, ""));
    if (await attempt(() => api.createFolder(path))) {
      toggleExpanded(inFolder, true);
      toggleExpanded(path, true);
    }
  };
  const rename = async (n: Node) => {
    if (n.kind === "note") {
      const t = await promptText("Rename note", n.title);
      if (t && t !== n.title) await attempt(() => api.rename(n.id!, t, false));
      return;
    }
    const name = await promptText(n.kind === "folder" ? "Rename folder" : "Rename file", n.name);
    if (!name || name === n.name) return;
    const res = await attempt(() => api.movePath(n.path, join(parent(n.path), name)));
    if (res && n.kind === "file") retarget((v) => (v.type === "file" && v.path === n.path ? { type: "file", path: res.path } : null));
  };
  const remove = async (n: Node) => {
    if (!confirm(n.kind === "folder" ? `Delete folder “${n.path}” and everything in it?` : `Delete “${n.name}”?`)) return;
    if (n.kind === "note") await attempt(() => api.remove(n.id!));
    else if (n.kind === "folder") await attempt(() => api.deleteFolder(n.path));
    else await attempt(() => api.deleteFile(n.path));
  };
  const menu = (e: React.MouseEvent, n: Node) => {
    const folder = n.kind === "folder" ? n.path : parent(n.path);
    showMenu(e, [
      ...(n.kind === "folder"
        ? [
            { label: "New note", action: () => void createNote({ folder }) },
            { label: "New folder", action: () => void newFolder(folder) },
            "-" as const,
          ]
        : [
            { label: "Open in new tab", action: () => open(n.kind === "note" ? { type: "note", id: n.id! } : { type: "file", path: n.path }, "tab") },
            { label: "Open to the right", action: () => open(n.kind === "note" ? { type: "note", id: n.id! } : { type: "file", path: n.path }, "split") },
            "-" as const,
          ]),
      ...(n.path ? [{ label: "Rename…", action: () => void rename(n) }, { label: "Delete", danger: true, action: () => void remove(n) }] : []),
    ]);
  };

  const renderNode = (n: Node, depth: number) => {
    const isOpen = layout.expanded.includes(n.path);
    const drag = {
      draggable: true,
      onDragStart: (e: DragEvent) => {
        e.dataTransfer.setData("text/x-gnote-path", n.path);
        if (n.kind !== "folder") e.dataTransfer.setData("text/x-gnote-link", n.kind === "note" ? `[[${n.title}]]` : `![[${n.name}]]`);
        e.dataTransfer.effectAllowed = "copyMove";
      },
    };
    const style = { paddingLeft: 8 + depth * 16 };
    if (n.kind === "folder")
      return (
        <div key={n.path} className="tree-item">
          <div
            className={`tree-item-self nav-folder-title${dropTarget === n.path ? " is-drop-target" : ""}`}
            style={style}
            {...drag}
            onClick={() => toggleExpanded(n.path)}
            onContextMenu={(e) => menu(e, n)}
            onDragOver={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setDropTarget(n.path);
            }}
            onDragLeave={() => setDropTarget((d) => (d === n.path ? undefined : d))}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              void moveInto(n.path, e);
            }}
          >
            <span className="tree-item-icon"><Icon name={isOpen ? "chevron-down" : "chevron-right"} size={14} /></span>
            <span className="tree-item-inner">{n.name}</span>
          </div>
          {isOpen && <div className="tree-item-children">{n.children.map((c) => renderNode(c, depth + 1))}</div>}
        </div>
      );
    const view = n.kind === "note" ? ({ type: "note", id: n.id! } as const) : ({ type: "file", path: n.path } as const);
    const ext = n.kind === "file" ? n.name.split(".").pop()?.toUpperCase() : undefined;
    return (
      <div
        key={n.path}
        className={`tree-item-self nav-file-title${activePath === n.path ? " is-active" : ""}`}
        style={style}
        title={n.path}
        {...drag}
        onClick={(e) => open(view, e.ctrlKey || e.metaKey ? "tab" : "current")}
        onAuxClick={(e) => e.button === 1 && open(view, "tab")}
        onContextMenu={(e) => menu(e, n)}
      >
        <span className="tree-item-inner">{n.name}</span>
        {ext && <span className="nav-file-tag">{ext}</span>}
      </div>
    );
  };

  return (
    <div className="nav-files">
      <div className="nav-header">
        <button className="clickable-icon" title="New note" onClick={() => void createNote()}><Icon name="file-plus" /></button>
        <button className="clickable-icon" title="New folder" onClick={() => void newFolder("")}><Icon name="folder-plus" /></button>
        <button className="clickable-icon" title="Collapse all" onClick={() => patch({ expanded: [] })}><Icon name="collapse" /></button>
      </div>
      <div
        className={`nav-files-container${dropTarget === "" ? " is-drop-target" : ""}`}
        onContextMenu={(e) => menu(e, root)}
        onDragOver={(e) => {
          e.preventDefault();
          setDropTarget("");
        }}
        onDragLeave={(e) => e.currentTarget === e.target && setDropTarget(undefined)}
        onDrop={(e) => {
          e.preventDefault();
          void moveInto("", e);
        }}
      >
        {root.children.map((c) => renderNode(c, 0))}
      </div>
    </div>
  );
}

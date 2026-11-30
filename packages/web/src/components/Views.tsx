import { useState, type ReactNode } from "react";
import { api, fileUrl, type VaultSettings } from "../api";
import { Icon } from "../icons";
import { closeTab, go, patch, retarget, useLayout, type Tab } from "../store";
import { attempt, createNote, notice, openLink, useVault } from "../vault";
import { DatasetsPage } from "../pages/DatasetsPage";
import { HealthPage } from "../pages/HealthPage";
import { GraphView } from "./GraphView";
import { quickSwitcher } from "./commands";

export function NoteLink({ id, className, children }: { id: string; className?: string; children?: ReactNode }) {
  return (
    <a className={className ?? "internal-link"} href={`/note/${encodeURIComponent(id)}`} onClick={(e) => {
      e.preventDefault();
      void openLink(id, e.ctrlKey || e.metaKey ? "tab" : "current");
    }}>
      {children ?? id}
    </a>
  );
}

function Header({ tab, title, children }: { tab: Tab; title: string; children?: ReactNode }) {
  return (
    <div className="view-header">
      <div className="view-header-nav">
        <button className="clickable-icon" disabled={!tab.back.length} onClick={() => go(-1)} title="Navigate back"><Icon name="arrow-left" /></button>
        <button className="clickable-icon" disabled={!tab.forward.length} onClick={() => go(1)} title="Navigate forward"><Icon name="arrow-right" /></button>
      </div>
      <div className="view-header-title">{title}</div>
      <div className="view-actions">{children}</div>
    </div>
  );
}

export function SimpleView({ tab }: { tab: Tab }) {
  const v = tab.view;
  if (v.type === "graph")
    return (
      <div className="view">
        <Header tab={tab} title="Graph view" />
        <div className="view-content no-padding"><GraphView /></div>
      </div>
    );
  if (v.type === "datasets" || v.type === "health")
    return (
      <div className="view">
        <Header tab={tab} title={v.type === "datasets" ? "Datasets" : "Vault health"} />
        <div className="view-content">{v.type === "datasets" ? <DatasetsPage /> : <HealthPage />}</div>
      </div>
    );
  if (v.type === "file") return <FileView tab={tab} path={v.path} />;
  return <EmptyView />;
}

function FileView({ tab, path }: { tab: Tab; path: string }) {
  const src = fileUrl(path);
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  const remove = async () => {
    if (!confirm(`Delete “${path}”?`)) return;
    if (await attempt(() => api.deleteFile(path).then(() => true))) retarget((v) => (v.type === "file" && v.path === path ? { type: "empty" } : null));
  };
  let body: ReactNode;
  if (/^(png|jpe?g|gif|svg|webp|bmp|avif|ico)$/.test(ext)) body = <img className="file-image" src={src} alt={path} />;
  else if (ext === "pdf") body = <iframe className="file-pdf" src={src} title={path} />;
  else if (/^(mp3|wav|ogg|m4a|flac)$/.test(ext)) body = <audio src={src} controls />;
  else if (/^(mp4|webm|mov|mkv|ogv)$/.test(ext)) body = <video className="file-video" src={src} controls />;
  else body = <div className="empty-state"><div className="empty-state-title">No preview for .{ext} files</div><a className="mod-cta button" href={src} download>Download</a></div>;
  return (
    <div className="view">
      <Header tab={tab} title={path}>
        <a className="clickable-icon" href={src} target="_blank" rel="noreferrer" title="Open original"><Icon name="arrow-up-right" /></a>
        <button className="clickable-icon" title="Copy embed link" onClick={() => void navigator.clipboard.writeText(`![[${path.split("/").pop()}]]`).then(() => notice("Copied"))}><Icon name="link" /></button>
        <button className="clickable-icon" title="Delete file" onClick={() => void remove()}><Icon name="trash" /></button>
      </Header>
      <div className="view-content file-view">{body}</div>
    </div>
  );
}

function EmptyView() {
  return (
    <div className="view">
      <div className="view-header"><div className="view-header-title">New tab</div></div>
      <div className="view-content empty-state">
        <div className="empty-state-container">
          <div className="empty-state-title">No file is open</div>
          <div className="empty-state-action" onClick={() => void createNote()}>Create new note <kbd>Alt N</kbd></div>
          <div className="empty-state-action" onClick={quickSwitcher}>Go to file <kbd>Ctrl O</kbd></div>
          <div className="empty-state-action" onClick={() => closeTab()}>Close</div>
        </div>
      </div>
    </div>
  );
}

export function SettingsModal({ close }: { close: () => void }) {
  const vault = useVault();
  const layout = useLayout();
  const [s, setS] = useState<VaultSettings>(vault.settings);
  const field = (k: Exclude<keyof VaultSettings, "bookmarks">, label: string, desc: string) => (
    <div className="setting-item">
      <div className="setting-item-info">
        <div className="setting-item-name">{label}</div>
        <div className="setting-item-description">{desc}</div>
      </div>
      <input value={s[k]} onChange={(e) => setS({ ...s, [k]: e.target.value })} />
    </div>
  );
  const toggle = (label: string, desc: string, value: boolean, set: (v: boolean) => void) => (
    <div className="setting-item">
      <div className="setting-item-info">
        <div className="setting-item-name">{label}</div>
        <div className="setting-item-description">{desc}</div>
      </div>
      <div className={`checkbox-container${value ? " is-enabled" : ""}`} onClick={() => set(!value)} />
    </div>
  );
  return (
    <div className="modal mod-settings">
      <div className="modal-close-button clickable-icon" onClick={close}><Icon name="x" /></div>
      <div className="modal-title">Settings</div>
      <div className="setting-group-title">Appearance</div>
      {toggle("Dark mode", "Use the dark color scheme.", layout.theme === "dark", (v) => patch({ theme: v ? "dark" : "light" }))}
      {toggle("Readable line length", "Limit maximum line length.", layout.readableWidth, (v) => patch({ readableWidth: v }))}
      {toggle("Live preview", "Hide Markdown syntax except on the line you're editing. Off = source mode.", layout.livePreview, (v) => patch({ livePreview: v }))}
      <div className="setting-group-title">Files &amp; links</div>
      {field("newNoteFolder", "Default location for new notes", "Folder for new notes; empty = vault root.")}
      {field("attachmentsFolder", "Attachment folder", "Pasted and dropped files go here.")}
      <div className="setting-group-title">Daily notes</div>
      {field("dailyFolder", "New file location", "Daily notes are placed in this folder.")}
      {field("dailyFormat", "Date format", "YYYY-MM-DD, ddd D MMM YYYY, [Week] ww…")}
      {field("dailyTemplate", "Template", "Title or path of a template note.")}
      <div className="setting-group-title">Templates</div>
      {field("templatesFolder", "Template folder location", "Notes in this folder are templates. {{title}}, {{date}}, {{time}}, {{date:YYYY}} are filled in.")}
      <div className="modal-buttons">
        <button onClick={close}>Cancel</button>
        <button
          className="mod-cta"
          onClick={async () => {
            if (await attempt(() => api.saveSettings(s))) {
              notice("Settings saved");
              close();
            }
          }}
        >
          Save
        </button>
      </div>
    </div>
  );
}

import { useEffect } from "react";
import { MenuHost, showMenu } from "./components/Menu";
import { NoteView } from "./components/NoteView";
import { ModalHost, openModal } from "./components/Prompt";
import { LeftSidebar, RightSidebar } from "./components/Sidebars";
import { SettingsModal, SimpleView } from "./components/Views";
import { commandPalette, onGlobalKey, quickSwitcher } from "./components/commands";
import { Icon } from "./icons";
import { activeTab, closeTab, focusTab, getLayout, open, patch, useLayout, viewFromUrl, type OpenTarget, type Pane } from "./store";
import { createNote, openDaily, openExternalFile, useNotices, useVault, VaultProvider, viewTitle } from "./vault";


export function App() {
  return (
    <VaultProvider>
      <Shell />
    </VaultProvider>
  );
}

function Shell() {
  const layout = useLayout();
  const vault = useVault();

  useEffect(() => {
    const v = viewFromUrl();
    if (v) open(v);
    else patch({});
    // Electron "Open with GNote" bridge — main.cjs calls this on cold start ("current") and second-instance ("tab").
    (window as unknown as { __gnoteOpenExternal?: (paths: string[], where?: OpenTarget) => void }).__gnoteOpenExternal = (paths, where = "tab") => {
      paths.forEach((p, i) => void openExternalFile(p, i === 0 ? where : "tab"));
    };
    window.addEventListener("keydown", onGlobalKey, true);
    return () => window.removeEventListener("keydown", onGlobalKey, true);
  }, []);

  useEffect(() => {
    document.body.classList.toggle("theme-dark", layout.theme === "dark");
    document.body.classList.toggle("theme-light", layout.theme === "light");
  }, [layout.theme]);

  useEffect(() => {
    const v = activeTab(layout).view;
    document.title = `${viewTitle(v, vault.notes)} - ${vault.root.split(/[\\/]/).pop() || "GNote"} - ${import.meta.env.DEV ? "GNote Dev" : "GNote"}`;
  }, [layout, vault]);

  const vaultName = vault.root.split(/[\\/]/).filter(Boolean).pop() ?? "vault";

  return (
    <div className={`app-container${layout.rightOpen ? " has-right-sidebar" : ""}`}>
      <div className="workspace-ribbon">
        <button className="clickable-icon" aria-expanded={layout.leftOpen} title="Toggle left sidebar" onClick={() => patch({ leftOpen: !layout.leftOpen })}><Icon name="sidebar-left" size={18} /></button>
        <button className="clickable-icon" title="Open quick switcher (Ctrl+O)" onClick={quickSwitcher}><Icon name="search" size={18} /></button>
        <button className="clickable-icon" title="Open graph view (Ctrl+G)" onClick={() => open({ type: "graph" })}><Icon name="graph" size={18} /></button>
        <button className="clickable-icon" title="Open today's daily note (Alt+D)" onClick={() => void openDaily()}><Icon name="calendar" size={18} /></button>
        <button className="clickable-icon" title="Create new note (Alt+N)" onClick={() => void createNote()}><Icon name="file-plus" size={18} /></button>
        <button className="clickable-icon" title="Open command palette (Ctrl+P)" onClick={commandPalette}><Icon name="terminal" size={18} /></button>
        <button className="clickable-icon" title="Datasets" onClick={() => open({ type: "datasets" })}><Icon name="table" size={18} /></button>
        <button className="clickable-icon" title="Vault health" onClick={() => open({ type: "health" })}><Icon name="activity" size={18} /></button>
        <div className="ribbon-spacer" />
        <button className="clickable-icon" title="Toggle theme" onClick={() => patch({ theme: layout.theme === "dark" ? "light" : "dark" })}><Icon name={layout.theme === "dark" ? "sun" : "moon"} size={18} /></button>
        <button className="clickable-icon" title="Settings (Ctrl+,)" onClick={() => openModal((close) => <SettingsModal close={close} />)}><Icon name="settings" size={18} /></button>
      </div>
      {layout.leftOpen && (
        <div className="workspace-split mod-left-split">
          <LeftSidebar />
          <div className="vault-profile" title={vault.root}>{vaultName}</div>
        </div>
      )}
      <div className="workspace-split mod-root">
        {layout.panes.map((p, i) => (
          <PaneView key={p.key} pane={p} index={i} active={i === layout.activePane} />
        ))}
      </div>
      {layout.rightOpen && (
        <div className="workspace-split mod-right-split" id="right-sidebar">
          <RightSidebar />
        </div>
      )}
      <button
        type="button"
        className="clickable-icon right-sidebar-toggle"
        aria-expanded={layout.rightOpen}
        aria-controls={layout.rightOpen ? "right-sidebar" : undefined}
        title={layout.rightOpen ? "Collapse right sidebar (Ctrl+Shift+R)" : "Expand right sidebar (Ctrl+Shift+R)"}
        onClick={() => patch({ rightOpen: !layout.rightOpen })}
      >
        <Icon name="sidebar-right" size={18} />
      </button>
      <StatusBar />
      <ModalHost />
      <MenuHost />
      <Notices />
    </div>
  );
}

function PaneView({ pane, index, active }: { pane: Pane; index: number; active: boolean }) {
  const { notes } = useVault();
  const tab = pane.tabs[pane.active];
  return (
    <div className={`workspace-pane${active ? " is-active" : ""}`} data-pane={index} onMouseDownCapture={() => getLayout().activePane !== index && patch({ activePane: index })}>
      <div className="workspace-tab-header-container">
        <div className="workspace-tab-header-container-inner">
          {pane.tabs.map((t, j) => (
            <div
              key={t.key}
              className={`workspace-tab-header${j === pane.active ? " is-active" : ""}`}
              onMouseDown={(e) => e.button === 0 && focusTab(index, j)}
              onAuxClick={(e) => e.button === 1 && closeTab(index, j)}
              onContextMenu={(e) =>
                showMenu(e, [
                  { label: "Close", action: () => closeTab(index, j) },
                  { label: "Split right", action: () => (focusTab(index, j), open(t.view, "split")) },
                ])
              }
              title={viewTitle(t.view, notes)}
            >
              <span className="workspace-tab-header-inner-title">{viewTitle(t.view, notes)}</span>
              <span
                className="workspace-tab-header-inner-close-button"
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  closeTab(index, j);
                }}
              >
                <Icon name="x" size={14} />
              </span>
            </div>
          ))}
          <button className="clickable-icon workspace-tab-header-new-tab" title="New tab" onClick={() => (focusTab(index, pane.active), open({ type: "empty" }, "tab"))}><Icon name="plus" size={16} /></button>
        </div>
      </div>
      <div className="workspace-leaf">
        {tab.view.type === "note" ? <NoteView key={`${tab.key}:${tab.view.id}`} tab={tab} pane={index} active={active} /> : <SimpleView tab={tab} />}
      </div>
    </div>
  );
}

function StatusBar() {
  const layout = useLayout();
  const vault = useVault();
  const tab = activeTab(layout);
  return (
    <div className="status-bar">
      {tab.view.type === "note" && (
        <div className="status-bar-item mod-clickable" onClick={() => patch({ livePreview: !layout.livePreview })} title="Toggle live preview / source mode">
          {tab.mode === "reading" ? "Reading" : layout.livePreview ? "Live preview" : "Source mode"}
        </div>
      )}
      <div className="status-bar-item">{vault.notes.length} notes</div>
      <div className="status-bar-item">{vault.tags.length} tags</div>
    </div>
  );
}

function Notices() {
  const list = useNotices();
  return (
    <div className="notice-container">
      {list.map((n) => (
        <div key={n.id} className="notice">{n.text}</div>
      ))}
    </div>
  );
}

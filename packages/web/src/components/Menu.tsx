import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

export interface MenuItem { label: string; icon?: string; danger?: boolean; action: () => void }
type MenuState = { x: number; y: number; items: (MenuItem | "-")[] } | null;

let menu: MenuState = null;
const subs = new Set<() => void>();
const set = (m: MenuState) => {
  menu = m;
  subs.forEach((s) => s());
};

/** Show an Obsidian-style context menu at the mouse position. */
export function showMenu(e: { clientX: number; clientY: number; preventDefault(): void; stopPropagation?(): void }, items: (MenuItem | "-")[]) {
  e.preventDefault();
  e.stopPropagation?.();
  set({ x: e.clientX, y: e.clientY, items });
}

export function MenuHost() {
  const m = useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    () => menu,
  );
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  useLayoutEffect(() => {
    if (!m || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    setPos({ x: Math.min(m.x, innerWidth - r.width - 8), y: Math.min(m.y, innerHeight - r.height - 8) });
  }, [m]);
  useEffect(() => {
    if (!m) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== "Escape") return;
      if (e.type === "mousedown" && ref.current?.contains(e.target as Node)) return;
      set(null);
    };
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", close);
    window.addEventListener("blur", close);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", close);
      window.removeEventListener("blur", close);
    };
  }, [m]);
  if (!m) return null;
  return (
    <div className="menu" ref={ref} style={{ left: pos.x, top: pos.y }}>
      {m.items.map((it, i) =>
        it === "-" ? (
          <div key={i} className="menu-separator" />
        ) : (
          <div
            key={i}
            className={`menu-item${it.danger ? " is-danger" : ""}`}
            onClick={() => {
              set(null);
              it.action();
            }}
          >
            {it.label}
          </div>
        ),
      )}
    </div>
  );
}

import { forceCenter, forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type Simulation, type SimulationLinkDatum, type SimulationNodeDatum } from "d3-force";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, type GraphData } from "../api";
import { useLive } from "../hooks";
import { open } from "../store";
import { openLink } from "../vault";
import { Icon } from "../icons";

interface GNode extends SimulationNodeDatum { id: string; title: string; tags: string[]; missing?: boolean; degree: number; depth: number }
type GLink = SimulationLinkDatum<GNode> & { source: GNode | string; target: GNode | string };

const css = (el: Element, name: string, fallback: string) => getComputedStyle(el).getPropertyValue(name).trim() || fallback;

/** Interactive force-directed graph (global, or local around `center`). */
export function GraphView({ center, compact }: { center?: string; compact?: boolean }) {
  const [depth, setDepth] = useState(1);
  const [filter, setFilter] = useState("");
  const [showMissing, setShowMissing] = useState(!compact);
  const [showOrphans, setShowOrphans] = useState(true);
  const [showSettings, setShowSettings] = useState(false);
  const { data } = useLive<GraphData>(() => api.graph(center, center ? depth : undefined), [center, depth]);
  const canvas = useRef<HTMLCanvasElement>(null);
  const wrap = useRef<HTMLDivElement>(null);

  const graph = useMemo(() => {
    if (!data) return undefined;
    const deg = new Map<string, number>();
    const links: GLink[] = [];
    const seen = new Set<string>();
    for (const e of data.edges) {
      const to = e.to ?? (showMissing ? e.target : undefined);
      if (!to || to === e.from) continue;
      const k = `${e.from}→${to}`;
      if (seen.has(k)) continue;
      seen.add(k);
      links.push({ source: e.from, target: to });
      deg.set(e.from, (deg.get(e.from) ?? 0) + 1);
      deg.set(to, (deg.get(to) ?? 0) + 1);
    }
    const f = filter.trim().toLowerCase();
    let nodes: GNode[] = data.nodes
      .filter((n) => showMissing || !n.missing)
      .map((n) => ({ ...n, degree: deg.get(n.id) ?? 0 }));
    if (!showOrphans) nodes = nodes.filter((n) => n.degree > 0 || n.id === center);
    if (f) nodes = nodes.filter((n) => n.title.toLowerCase().includes(f) || n.tags.some((t) => t.toLowerCase().includes(f.replace(/^#|^tag:/, ""))));
    const ids = new Set(nodes.map((n) => n.id));
    return { nodes, links: links.filter((l) => ids.has(l.source as string) && ids.has(l.target as string)) };
  }, [data, showMissing, showOrphans, filter, center]);

  useEffect(() => {
    const cv = canvas.current;
    const box = wrap.current;
    if (!cv || !box || !graph) return;
    const ctx = cv.getContext("2d")!;
    let w = 0;
    let h = 0;
    const dpr = devicePixelRatio || 1;
    let view = { x: 0, y: 0, k: 1 };
    let hover: GNode | undefined;
    let drag: { node?: GNode; sx: number; sy: number; vx: number; vy: number; moved: boolean } | undefined;
    let userAdjusted = false;
    let fitted = false;
    const prev = (cv as unknown as { _pos?: Map<string, { x: number; y: number }> })._pos ?? new Map();
    for (const n of graph.nodes) {
      const p = prev.get(n.id);
      if (p) Object.assign(n, p);
    }
    const nbrs = new Map<string, Set<string>>();
    for (const l of graph.links) {
      const s = l.source as string;
      const t = l.target as string;
      (nbrs.get(s) ?? nbrs.set(s, new Set()).get(s)!).add(t);
      (nbrs.get(t) ?? nbrs.set(t, new Set()).get(t)!).add(s);
    }
    const radius = (n: GNode) => 3 + Math.sqrt(n.degree) * (compact ? 1.6 : 2.2);
    const sim: Simulation<GNode, GLink> = forceSimulation(graph.nodes)
      .force("link", forceLink<GNode, GLink>(graph.links).id((d) => d.id).distance(compact ? 40 : 60))
      .force("charge", forceManyBody().strength(compact ? -90 : -160))
      .force("center", forceCenter(0, 0))
      .force("x", forceX(0).strength(0.04))
      .force("y", forceY(0).strength(0.04))
      .force("collide", forceCollide<GNode>().radius((d) => radius(d) + 4));

    const fitView = () => {
      if (!graph.nodes.length || !w || !h) return;
      const pad = compact ? 36 : 76;
      const xs = graph.nodes.map((n) => n.x ?? 0);
      const ys = graph.nodes.map((n) => n.y ?? 0);
      const minX = Math.min(...xs) - pad;
      const maxX = Math.max(...xs) + pad;
      const minY = Math.min(...ys) - pad;
      const maxY = Math.max(...ys) + pad;
      const bw = Math.max(1, maxX - minX);
      const bh = Math.max(1, maxY - minY);
      const k = Math.max(0.12, Math.min(Math.min(w / bw, h / bh), compact ? 1.2 : 1));
      view = { k, x: -((minX + maxX) / 2) * k, y: -((minY + maxY) / 2) * k };
    };

    const resize = () => {
      w = box.clientWidth;
      h = box.clientHeight;
      cv.width = w * dpr;
      cv.height = h * dpr;
      cv.style.width = `${w}px`;
      cv.style.height = `${h}px`;
      draw();
    };
    const toWorld = (x: number, y: number) => ({ x: (x - w / 2 - view.x) / view.k, y: (y - h / 2 - view.y) / view.k });
    const pick = (x: number, y: number) => {
      const p = toWorld(x, y);
      let best: GNode | undefined;
      let bd = Infinity;
      for (const n of graph.nodes) {
        const d = Math.hypot((n.x ?? 0) - p.x, (n.y ?? 0) - p.y);
        if (d < radius(n) + 4 / view.k && d < bd) {
          bd = d;
          best = n;
        }
      }
      return best;
    };
    function draw() {
      const c = {
        line: css(cv!, "--graph-line", "#555"),
        node: css(cv!, "--graph-node", "#999"),
        missing: css(cv!, "--graph-node-unresolved", "#666"),
        accent: css(cv!, "--interactive-accent", "#7f6df2"),
        tag: css(cv!, "--graph-node-tag", "#58a55c"),
        text: css(cv!, "--text-muted", "#aaa"),
        bg: css(cv!, "--background-primary", "#1e1e1e"),
      };
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.translate(w / 2 + view.x, h / 2 + view.y);
      ctx.scale(view.k, view.k);
      const focus = hover ? nbrs.get(hover.id) ?? new Set<string>() : undefined;
      const dim = (id: string) => focus && id !== hover!.id && !focus.has(id);
      ctx.lineWidth = 1 / view.k;
      for (const l of graph!.links) {
        const s = l.source as GNode;
        const t = l.target as GNode;
        const lit = hover && (s === hover || t === hover);
        ctx.strokeStyle = lit ? c.accent : c.line;
        ctx.globalAlpha = focus && !lit ? 0.15 : lit ? 0.9 : 0.5;
        ctx.beginPath();
        ctx.moveTo(s.x!, s.y!);
        ctx.lineTo(t.x!, t.y!);
        ctx.stroke();
      }
      for (const n of graph!.nodes) {
        ctx.globalAlpha = dim(n.id) ? 0.2 : 1;
        ctx.fillStyle = n === hover || n.id === center ? c.accent : n.missing ? c.missing : n.tags.length ? c.tag : c.node;
        ctx.beginPath();
        ctx.arc(n.x!, n.y!, radius(n), 0, Math.PI * 2);
        ctx.fill();
      }
      const showLabels = view.k > (compact ? 0.9 : 0.6);
      const fontFamily = getComputedStyle(document.body).fontFamily || "sans-serif";
      ctx.font = `${12 / Math.max(view.k, 0.8)}px ${fontFamily}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      const priority = (n: GNode) => (n === hover ? 1000 : n.id === center ? 500 : 0) + n.degree;
      const labelNodes = graph!.nodes
        .filter((n) => (showLabels || n === hover || n.id === center) && !dim(n.id))
        .sort((a, b) => priority(b) - priority(a));
      const labelHeight = 14 / Math.max(view.k, 0.8);
      const placed: { x1: number; x2: number; y1: number; y2: number }[] = [];
      for (const n of labelNodes) {
        const width = ctx.measureText(n.title).width;
        const y = n.y! + radius(n) + 3;
        const box = { x1: n.x! - width / 2 - 3, x2: n.x! + width / 2 + 3, y1: y, y2: y + labelHeight };
        const important = n === hover || n.id === center;
        if (!important && placed.some((p) => box.x1 < p.x2 && box.x2 > p.x1 && box.y1 < p.y2 && box.y2 > p.y1)) continue;
        placed.push(box);
        ctx.globalAlpha = important ? 1 : Math.min(1, (view.k - 0.5) * 1.5);
        ctx.fillStyle = n === hover ? c.accent : c.text;
        ctx.fillText(n.title, n.x!, y);
      }
      ctx.globalAlpha = 1;
    }
    sim.on("tick", () => {
      if (!fitted && !userAdjusted && sim.alpha() < 0.35) {
        fitted = true;
        fitView();
      }
      draw();
    });

    const onDown = (e: PointerEvent) => {
      userAdjusted = true;
      const r = cv.getBoundingClientRect();
      const node = pick(e.clientX - r.left, e.clientY - r.top);
      drag = { node, sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y, moved: false };
      cv.setPointerCapture(e.pointerId);
      if (node) {
        node.fx = node.x;
        node.fy = node.y;
        sim.alphaTarget(0.2).restart();
      }
    };
    const onMove = (e: PointerEvent) => {
      const r = cv.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      if (!drag) {
        const n = pick(x, y);
        if (n !== hover) {
          hover = n;
          cv.style.cursor = n ? "pointer" : "grab";
          draw();
        }
        return;
      }
      if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 3) drag.moved = true;
      if (drag.node) {
        const p = toWorld(x, y);
        drag.node.fx = p.x;
        drag.node.fy = p.y;
      } else {
        view = { ...view, x: drag.vx + e.clientX - drag.sx, y: drag.vy + e.clientY - drag.sy };
        draw();
      }
    };
    const onUp = (e: PointerEvent) => {
      if (!drag) return;
      const d = drag;
      drag = undefined;
      if (d.node) {
        d.node.fx = null;
        d.node.fy = null;
        sim.alphaTarget(0);
        if (!d.moved) {
          const where = e.ctrlKey || e.metaKey ? "tab" : "current";
          if (d.node.missing) void openLink(d.node.title, where);
          else open({ type: "note", id: d.node.id }, where);
        }
      }
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      userAdjusted = true;
      const r = cv.getBoundingClientRect();
      const x = e.clientX - r.left - w / 2;
      const y = e.clientY - r.top - h / 2;
      const k = Math.min(6, Math.max(0.1, view.k * Math.exp(-e.deltaY * 0.0015)));
      view = { k, x: x - ((x - view.x) * k) / view.k, y: y - ((y - view.y) * k) / view.k };
      draw();
    };
    const onLeave = () => {
      hover = undefined;
      draw();
    };
    cv.addEventListener("pointerdown", onDown);
    cv.addEventListener("pointermove", onMove);
    cv.addEventListener("pointerup", onUp);
    cv.addEventListener("pointerleave", onLeave);
    cv.addEventListener("wheel", onWheel, { passive: false });
    const ro = new ResizeObserver(resize);
    ro.observe(box);
    const themeObs = new MutationObserver(draw);
    themeObs.observe(document.body, { attributes: true, attributeFilter: ["class"] });
    resize();
    return () => {
      (cv as unknown as { _pos?: Map<string, { x: number; y: number }> })._pos = new Map(graph.nodes.map((n) => [n.id, { x: n.x ?? 0, y: n.y ?? 0 }]));
      sim.stop();
      ro.disconnect();
      themeObs.disconnect();
      cv.removeEventListener("pointerdown", onDown);
      cv.removeEventListener("pointermove", onMove);
      cv.removeEventListener("pointerup", onUp);
      cv.removeEventListener("pointerleave", onLeave);
      cv.removeEventListener("wheel", onWheel);
    };
  }, [graph, center, compact]);

  return (
    <div className={`graph-view${compact ? " is-compact" : ""}`}>
      <div className="graph-wrap" ref={wrap}>
        <canvas ref={canvas} />
      </div>
      <div className={`graph-controls${showSettings ? " is-open" : ""}`}>
        <button className="clickable-icon graph-controls-toggle" title="Graph settings" onClick={() => setShowSettings((s) => !s)}><Icon name="settings" /></button>
        {showSettings && (
          <div className="graph-controls-body">
            <input type="search" placeholder="Search files or tags…" value={filter} onChange={(e) => setFilter(e.target.value)} />
            <label><input type="checkbox" checked={showMissing} onChange={(e) => setShowMissing(e.target.checked)} /> Unresolved links</label>
            <label><input type="checkbox" checked={showOrphans} onChange={(e) => setShowOrphans(e.target.checked)} /> Orphans</label>
            {center && (
              <label className="graph-depth">
                Depth <input type="range" min={1} max={4} value={depth} onChange={(e) => setDepth(Number(e.target.value))} /> {depth}
              </label>
            )}
            <div className="graph-stats">{graph ? `${graph.nodes.length} notes · ${graph.links.length} links` : ""}</div>
          </div>
        )}
      </div>
    </div>
  );
}

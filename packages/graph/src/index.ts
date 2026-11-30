import type { Note, WikiLink } from "@gnote/core";

/** Minimal view of a vault the graph needs; keeps the package decoupled from storage. */
export interface NoteSource {
  notes(): Note[];
  get(id: string): Note | undefined;
  resolve(target: string): Note | undefined;
  /** Whether a link target is an attachment (image, PDF…) rather than a missing note. */
  isFile?(target: string): boolean;
}

export interface Edge {
  from: string;
  /** Resolved note id, or undefined for a red link. */
  to?: string;
  target: string;
  kind: string;
  section?: string;
  embed: boolean;
  label?: string;
  line?: number;
}

export interface RedLink {
  target: string;
  from: string[];
}

export interface Subgraph {
  nodes: { id: string; title: string; tags: string[]; missing?: boolean; depth: number }[];
  edges: Edge[];
}

export class LinkGraph {
  private out = new Map<string, Edge[]>();
  private in = new Map<string, Edge[]>();
  private red = new Map<string, Set<string>>();

  constructor(private readonly source: NoteSource) {
    this.rebuild();
  }

  rebuild(): void {
    this.out.clear();
    this.in.clear();
    this.red.clear();
    for (const note of this.source.notes()) this.addNote(note);
  }

  private addNote(note: Note) {
    const edges = note.links.map((l) => this.toEdge(note, l));
    this.out.set(note.id, edges);
    for (const e of edges) {
      if (e.to) {
        const list = this.in.get(e.to) ?? [];
        list.push(e);
        this.in.set(e.to, list);
      } else if (e.target && !this.source.isFile?.(e.target)) {
        const key = e.target;
        const set = this.red.get(key) ?? new Set();
        set.add(note.id);
        this.red.set(key, set);
      }
    }
  }

  private toEdge(note: Note, l: WikiLink): Edge {
    // `[[#Section]]` links point at the note itself.
    const to = l.target ? this.source.resolve(l.target)?.id : note.id;
    return {
      from: note.id,
      to,
      target: l.target || note.title,
      kind: l.kind,
      section: l.section,
      embed: l.embed,
      label: l.label,
      line: l.position?.line,
    };
  }

  outgoing(id: string): Edge[] {
    return this.out.get(id) ?? [];
  }

  /** "What links here". Excludes self-links. */
  backlinks(id: string): Edge[] {
    return (this.in.get(id) ?? []).filter((e) => e.from !== id);
  }

  /** Distinct note ids linking to `id`. */
  referrers(id: string): string[] {
    return [...new Set(this.backlinks(id).map((e) => e.from))];
  }

  /** Typed relations grouped by field name, both directions. */
  relations(id: string): { outgoing: Record<string, Edge[]>; incoming: Record<string, Edge[]> } {
    const group = (edges: Edge[]) =>
      edges
        .filter((e) => e.kind !== "body")
        .reduce<Record<string, Edge[]>>((acc, e) => ((acc[e.kind] ??= []).push(e), acc), {});
    return { outgoing: group(this.outgoing(id)), incoming: group(this.backlinks(id)) };
  }

  /** Links to notes that don't exist yet (Wikipedia "red links"), most wanted first. */
  redLinks(): RedLink[] {
    return [...this.red.entries()]
      .map(([target, from]) => ({ target, from: [...from] }))
      .sort((a, b) => b.from.length - a.from.length || a.target.localeCompare(b.target));
  }

  /** Notes with no links in or out. */
  orphans(): string[] {
    return this.source
      .notes()
      .filter((n) => this.backlinks(n.id).length === 0 && this.outgoing(n.id).every((e) => !e.to || e.to === n.id))
      .map((n) => n.id);
  }

  /** Breadth-first neighbourhood in both directions. */
  neighborhood(id: string, depth = 1, opts: { includeMissing?: boolean } = {}): Subgraph {
    const depthOf = new Map<string, number>([[id, 0]]);
    const edges = new Map<string, Edge>();
    const missing = new Map<string, number>();
    let frontier = [id];
    for (let d = 1; d <= depth && frontier.length; d++) {
      const next: string[] = [];
      for (const cur of frontier) {
        for (const e of [...this.outgoing(cur), ...this.backlinks(cur)]) {
          if (!e.to) {
            if (opts.includeMissing && e.from === cur) {
              edges.set(edgeKey(e), e);
              if (!missing.has(e.target)) missing.set(e.target, d);
            }
            continue;
          }
          edges.set(edgeKey(e), e);
          const other = e.from === cur ? e.to : e.from;
          if (!depthOf.has(other)) {
            depthOf.set(other, d);
            next.push(other);
          }
        }
      }
      frontier = next;
    }
    const nodes: Subgraph["nodes"] = [...depthOf.entries()].flatMap(([nid, depth]) => {
      const n = this.source.get(nid);
      return n ? [{ id: n.id, title: n.title, tags: n.tags, depth }] : [];
    });
    for (const [target, d] of missing) nodes.push({ id: `missing:${target}`, title: target, tags: [], missing: true, depth: d });
    return {
      nodes,
      edges: [...edges.values()]
        .filter((e) => (e.to ? depthOf.has(e.to) : missing.has(e.target)) && depthOf.has(e.from))
        .map((e) => (e.to ? e : { ...e, to: `missing:${e.target}` })),
    };
  }

  /** Shortest undirected path between two notes, as a list of ids. */
  path(fromId: string, toId: string): string[] | undefined {
    const prev = new Map<string, string | null>([[fromId, null]]);
    const queue = [fromId];
    while (queue.length) {
      const cur = queue.shift()!;
      if (cur === toId) {
        const out: string[] = [];
        for (let x: string | null = cur; x; x = prev.get(x) ?? null) out.unshift(x);
        return out;
      }
      for (const e of [...this.outgoing(cur), ...this.backlinks(cur)]) {
        const other = e.from === cur ? e.to : e.from;
        if (other && !prev.has(other)) {
          prev.set(other, cur);
          queue.push(other);
        }
      }
    }
    return undefined;
  }

  toJSON(): Subgraph {
    const nodes = this.source.notes().map((n) => ({ id: n.id, title: n.title, tags: n.tags, depth: 0 }));
    const edges = [...this.out.values()].flat().filter((e) => e.to);
    return { nodes, edges };
  }

  toDot(graph: Subgraph = this.toJSON()): string {
    const q = (s: string) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
    const lines = ["digraph gnote {", "  rankdir=LR;", "  node [shape=box, style=rounded];"];
    for (const n of graph.nodes) lines.push(`  ${q(n.id)} [label=${q(n.title)}${n.missing ? ", color=red, fontcolor=red" : ""}];`);
    for (const e of graph.edges) lines.push(`  ${q(e.from)} -> ${q(e.to!)}${e.kind !== "body" ? ` [label=${q(e.kind)}]` : ""}${e.embed ? " [style=dashed]" : ""};`);
    lines.push("}");
    return lines.join("\n");
  }

  toMermaid(graph: Subgraph = this.toJSON()): string {
    const id = (s: string) => "n" + [...s].map((c) => c.charCodeAt(0).toString(36)).join("");
    const label = (s: string) => s.replace(/"/g, "#quot;");
    const lines = ["graph LR"];
    for (const n of graph.nodes) lines.push(`  ${id(n.id)}["${label(n.title)}"]`);
    for (const e of graph.edges) lines.push(`  ${id(e.from)} -->${e.kind !== "body" ? `|${label(e.kind)}|` : ""} ${id(e.to!)}`);
    return lines.join("\n");
  }
}

function edgeKey(e: Edge): string {
  return `${e.from}\u0000${e.to ?? "missing:" + e.target}\u0000${e.kind}\u0000${e.section ?? ""}`;
}

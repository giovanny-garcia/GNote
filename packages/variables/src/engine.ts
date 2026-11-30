import { maskCode, type FieldValue, type Note } from "@gnote/core";
import { ExprError, parse, type Node } from "./expr.js";

/** What the engine needs from the outside world. */
export interface VariableHost {
  notes(): Note[];
  get(id: string): Note | undefined;
  resolve(target: string): Note | undefined;
  /** Optional: powers `notes("tag:x status:active")`. */
  query?(q: string): Note[];
  /** Optional: powers `backlinks()` / `[[X]].backlinks`. */
  referrers?(id: string): string[];
}

/** A reference to a note inside an expression; member access reads its (computed) fields. */
export class NoteValue {
  constructor(readonly id: string) {}
}

export type Value = number | string | boolean | null | NoteValue | Value[] | { [k: string]: Value };

export interface Result {
  value: Value;
  error?: string;
}

export interface FieldInfo {
  name: string;
  raw: FieldValue;
  value: Value;
  computed: boolean;
  expression?: string;
  error?: string;
}

export interface FlowEdge {
  from: string;
  to: string;
  /** Fields of `from` that `to` reads. */
  fields: string[];
}

const META = new Set(["id", "title", "path", "tags", "aliases", "backlinks", "links"]);

export function isExpression(v: FieldValue | undefined): v is string {
  return typeof v === "string" && v.trimStart().startsWith("=") && !v.trimStart().startsWith("==");
}

function expressionOf(v: string): string {
  return v.trimStart().slice(1);
}

const num = (v: Value, what = "value"): number => {
  if (v === null || v === "") return 0;
  if (typeof v === "boolean") return v ? 1 : 0;
  const n = typeof v === "number" ? v : Number(v);
  if (typeof v === "object" || Number.isNaN(n)) throw new ExprError(`Expected a number for ${what}, got ${display(v)}`, "#TYPE");
  return n;
};

const truthy = (v: Value) => !(v === null || v === false || v === 0 || v === "" || (Array.isArray(v) && v.length === 0));
const flat = (args: Value[]): Value[] => args.flatMap((a) => (Array.isArray(a) ? flat(a) : [a]));
const nums = (args: Value[]) => flat(args).filter((v) => v !== null && v !== "").map((v) => num(v));

function equal(a: Value, b: Value): boolean {
  if (a instanceof NoteValue && b instanceof NoteValue) return a.id === b.id;
  if (typeof a === "number" || typeof b === "number") {
    const an = Number(a);
    const bn = Number(b);
    if (!Number.isNaN(an) && !Number.isNaN(bn) && a !== null && b !== null) return an === bn;
  }
  if (typeof a === "string" && typeof b === "string") return a.toLowerCase() === b.toLowerCase();
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Human-readable rendering of a value (used for interpolation). */
export function display(v: Value, titleOf: (id: string) => string = (id) => id): string {
  if (v === null || v === undefined) return "";
  if (v instanceof NoteValue) return titleOf(v.id);
  if (Array.isArray(v)) return v.map((x) => display(x, titleOf)).join(", ");
  if (typeof v === "number") return Number.isInteger(v) ? String(v) : String(Math.round(v * 1e10) / 1e10);
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

/**
 * Evaluates frontmatter variables, `=expressions` and `{{interpolation}}` across notes,
 * caching results and tracking which notes read which, so changes can flow downstream.
 */
export class VariableEngine {
  private cache = new Map<string, Result>();
  private astCache = new Map<string, Node | ExprError>();
  private reads = new Map<string, Map<string, Set<string>>>();
  private stack: string[] = [];
  private tracker: string[] = [];

  constructor(private readonly host: VariableHost) {}

  invalidate(): void {
    this.cache.clear();
    this.reads.clear();
  }

  private ast(src: string): Node {
    let n = this.astCache.get(src);
    if (!n) {
      try {
        n = parse(src);
      } catch (e) {
        n = e instanceof ExprError ? e : new ExprError(String(e));
      }
      if (this.astCache.size > 5000) this.astCache.clear();
      this.astCache.set(src, n);
    }
    if (n instanceof ExprError) throw n;
    return n;
  }

  private recordRead(fromNote: string, field: string) {
    const reader = this.tracker[this.tracker.length - 1];
    if (!reader || reader === fromNote) return;
    let byNote = this.reads.get(reader);
    if (!byNote) this.reads.set(reader, (byNote = new Map()));
    let fields = byNote.get(fromNote);
    if (!fields) byNote.set(fromNote, (fields = new Set()));
    fields.add(field);
  }

  /** Value of a single field (evaluating it if it is an `=expression`). */
  value(id: string, field: string): Result {
    const note = this.host.get(id);
    if (!note) return { value: null, error: `#REF: no note ${id}` };
    this.recordRead(id, field);
    const key = `${id}\u0000${field}`;
    const cached = this.cache.get(key);
    if (cached) return cached;
    if (this.stack.includes(key)) {
      const cycle = [...this.stack.slice(this.stack.indexOf(key)), key].map((k) => k.replace("\u0000", ".")).join(" → ");
      throw new ExprError(`Circular reference: ${cycle}`, "#CYCLE");
    }
    const raw = this.rawField(note, field);
    let result: Result;
    if (isExpression(raw)) {
      this.stack.push(key);
      this.tracker.push(id);
      try {
        result = { value: this.eval(this.ast(expressionOf(raw)), note) };
      } catch (e) {
        if (e instanceof ExprError && e.code === "#CYCLE" && this.stack[0] !== key) {
          throw e;
        }
        result = { value: null, error: errorText(e) };
      } finally {
        this.stack.pop();
        this.tracker.pop();
      }
    } else {
      result = { value: this.linkify(raw) };
    }
    this.cache.set(key, result);
    return result;
  }

  /** Field values that are wikilinks (`"[[X]]"`, or unquoted YAML `[[X]]`) become navigable note references. */
  private linkify(v: FieldValue | undefined): Value {
    if (typeof v === "string") {
      const m = /^\s*\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]\s*$/.exec(v);
      const n = m && this.host.resolve(m[1].trim());
      return n ? new NoteValue(n.id) : v;
    }
    if (Array.isArray(v)) {
      if (v.length === 1 && Array.isArray(v[0]) && v[0].length === 1 && typeof v[0][0] === "string") {
        const n = this.host.resolve(v[0][0]);
        if (n) return new NoteValue(n.id);
      }
      return v.map((x) => this.linkify(x));
    }
    return toValue(v);
  }

  private rawField(note: Note, field: string): FieldValue | undefined {
    if (field in note.fields) return note.fields[field];
    const lower = field.toLowerCase();
    const k = Object.keys(note.fields).find((f) => f.toLowerCase() === lower);
    return k ? note.fields[k] : undefined;
  }

  /** All fields of a note with their evaluated values. */
  fields(id: string): FieldInfo[] {
    const note = this.host.get(id);
    if (!note) return [];
    return Object.entries(note.fields).map(([name, raw]) => {
      const r = this.value(id, name);
      return {
        name,
        raw,
        value: r.value,
        computed: isExpression(raw),
        ...(isExpression(raw) ? { expression: expressionOf(raw) } : {}),
        ...(r.error ? { error: r.error } : {}),
      };
    });
  }

  /** Plain object of evaluated fields, e.g. for export. */
  resolvedFields(id: string): Record<string, FieldValue> {
    return Object.fromEntries(this.fields(id).map((f) => [f.name, toPlain(f.value, (nid) => this.host.get(nid)?.title ?? nid)]));
  }

  /** Evaluate an ad-hoc expression in the context of a note. */
  evaluate(id: string, expression: string): Result {
    const note = this.host.get(id);
    if (!note) return { value: null, error: `#REF: no note ${id}` };
    this.tracker.push(id);
    try {
      return { value: this.eval(this.ast(expression), note) };
    } catch (e) {
      return { value: null, error: errorText(e) };
    } finally {
      this.tracker.pop();
    }
  }

  /**
   * Replace `{{ expression }}` outside code with its value. `\{{` escapes.
   * `format` lets renderers wrap values/errors (e.g. as HTML).
   */
  interpolate(
    id: string,
    text: string,
    format: { value?: (s: string, expr: string) => string; error?: (msg: string, expr: string) => string } = {},
  ): string {
    const masked = maskCode(text);
    let out = "";
    let last = 0;
    for (const m of masked.matchAll(/(\\?)\{\{([\s\S]+?)\}\}/g)) {
      const start = m.index!;
      out += text.slice(last, start);
      last = start + m[0].length;
      if (m[1]) {
        out += text.slice(start + 1, last);
        continue;
      }
      const expr = text.slice(start + 2, last - 2).trim();
      const r = this.evaluate(id, expr);
      if (r.error) out += format.error ? format.error(r.error, expr) : `⟨${r.error}⟩`;
      else {
        const s = display(r.value, (nid) => this.host.get(nid)?.title ?? nid);
        out += format.value ? format.value(s, expr) : s;
      }
    }
    return out + text.slice(last);
  }

  /** Evaluate everything a note computes so that its dependencies are recorded. */
  private touch(id: string) {
    const note = this.host.get(id);
    if (!note) return;
    this.fields(id);
    this.interpolate(id, note.body);
  }

  /** Upstream: which notes (and fields) this note reads. */
  dependencies(id: string): FlowEdge[] {
    this.touch(id);
    return [...(this.reads.get(id) ?? new Map()).entries()].map(([from, fields]) => ({ from, to: id, fields: [...fields].sort() }));
  }

  /** Downstream: which notes read this note, directly. */
  dependents(id: string): FlowEdge[] {
    for (const n of this.host.notes()) this.touch(n.id);
    const out: FlowEdge[] = [];
    for (const [reader, byNote] of this.reads) {
      const fields = byNote.get(id);
      if (fields) out.push({ from: id, to: reader, fields: [...fields].sort() });
    }
    return out;
  }

  /** Every note that (transitively) depends on `id` — what must be recomputed if it changes. */
  impact(id: string): string[] {
    const seen = new Set<string>();
    const queue = [id];
    while (queue.length) {
      const cur = queue.shift()!;
      for (const e of this.dependents(cur)) {
        if (!seen.has(e.to) && e.to !== id) {
          seen.add(e.to);
          queue.push(e.to);
        }
      }
    }
    return [...seen];
  }

  /** Every expression error in the vault. */
  check(): { id: string; field?: string; error: string }[] {
    const out: { id: string; field?: string; error: string }[] = [];
    for (const n of this.host.notes()) {
      for (const f of this.fields(n.id)) if (f.error) out.push({ id: n.id, field: f.name, error: f.error });
      this.interpolate(n.id, n.body, { error: (msg, expr) => (out.push({ id: n.id, error: `{{${expr}}}: ${msg}` }), "") });
    }
    return out;
  }

  // ---- evaluation ----

  private member(obj: Value, prop: string, self: Note): Value {
    if (obj instanceof NoteValue) {
      const n = this.host.get(obj.id);
      if (!n) throw new ExprError(`No note ${obj.id}`, "#REF");
      if (META.has(prop) && this.rawField(n, prop) === undefined) {
        switch (prop) {
          case "id":
            return n.id;
          case "title":
            return n.title;
          case "path":
            return n.path;
          case "tags":
            return n.tags;
          case "aliases":
            return n.aliases;
          case "backlinks":
            return (this.host.referrers?.(n.id) ?? []).map((x) => new NoteValue(x));
          case "links":
            return n.links.flatMap((l) => {
              const t = this.host.resolve(l.target);
              return t ? [new NoteValue(t.id)] : [];
            });
        }
      }
      if (prop === "title" || prop === "id") return prop === "title" ? n.title : n.id;
      const r = this.value(n.id, prop);
      if (r.error) throw new ExprError(`${n.title}.${prop}: ${r.error}`, "#REF");
      return r.value;
    }
    if (Array.isArray(obj)) return obj.flatMap((x) => {
      const v = this.member(x, prop, self);
      return Array.isArray(v) ? v : [v];
    });
    if (obj && typeof obj === "object") return (obj as Record<string, Value>)[prop] ?? null;
    if (typeof obj === "string" && prop === "length") return obj.length;
    if (obj === null) return null;
    throw new ExprError(`Cannot read '${prop}' of ${display(obj)}`, "#TYPE");
  }

  private eval(node: Node, self: Note): Value {
    switch (node.type) {
      case "num":
      case "str":
      case "bool":
        return node.value;
      case "null":
        return null;
      case "ident":
        if (node.name === "this") return new NoteValue(self.id);
        return this.member(new NoteValue(self.id), node.name, self);
      case "ref": {
        const n = node.target ? this.host.resolve(node.target) : self;
        if (!n) throw new ExprError(`No note named "${node.target}"`, "#REF");
        return new NoteValue(n.id);
      }
      case "member":
        return this.member(this.eval(node.object, self), node.property, self);
      case "index": {
        const obj = this.eval(node.object, self);
        const idx = this.eval(node.index, self);
        if (Array.isArray(obj)) {
          const i = num(idx, "index");
          return obj[i < 0 ? obj.length + i : i] ?? null;
        }
        return this.member(obj, String(idx), self);
      }
      case "list":
        return node.items.map((i) => this.eval(i, self));
      case "unary": {
        const v = this.eval(node.arg, self);
        if (node.op === "!") return !truthy(v);
        return node.op === "-" ? -num(v) : num(v);
      }
      case "cond":
        return truthy(this.eval(node.test, self)) ? this.eval(node.then, self) : this.eval(node.else, self);
      case "binary": {
        if (node.op === "&&") {
          const l = this.eval(node.left, self);
          return truthy(l) ? this.eval(node.right, self) : l;
        }
        if (node.op === "||") {
          const l = this.eval(node.left, self);
          return truthy(l) ? l : this.eval(node.right, self);
        }
        if (node.op === "??") {
          const l = this.eval(node.left, self);
          return l === null ? this.eval(node.right, self) : l;
        }
        const l = this.eval(node.left, self);
        const r = this.eval(node.right, self);
        switch (node.op) {
          case "+":
            if (typeof l === "string" || typeof r === "string") return display(l, (id) => this.host.get(id)?.title ?? id) + display(r, (id) => this.host.get(id)?.title ?? id);
            return num(l) + num(r);
          case "-":
            return num(l) - num(r);
          case "*":
            return num(l) * num(r);
          case "/": {
            const d = num(r);
            if (d === 0) throw new ExprError("Division by zero", "#DIV/0");
            return num(l) / d;
          }
          case "%":
            return num(l) % num(r);
          case "**":
            return num(l) ** num(r);
          case "==":
            return equal(l, r);
          case "!=":
            return !equal(l, r);
          case "<":
          case "<=":
          case ">":
          case ">=": {
            const c = typeof l === "string" && typeof r === "string" && (Number.isNaN(Number(l)) || Number.isNaN(Number(r))) ? l.localeCompare(r) : num(l) - num(r);
            return node.op === "<" ? c < 0 : node.op === "<=" ? c <= 0 : node.op === ">" ? c > 0 : c >= 0;
          }
        }
        throw new ExprError(`Unknown operator ${node.op}`);
      }
      case "call":
        return this.call(node.name, node.args, self);
    }
  }

  private call(name: string, argNodes: Node[], self: Note): Value {
    // Lazy functions first.
    if (name === "if") {
      if (argNodes.length < 2) throw new ExprError("if(condition, then, else)");
      return truthy(this.eval(argNodes[0], self)) ? this.eval(argNodes[1], self) : argNodes[2] ? this.eval(argNodes[2], self) : null;
    }
    if (name === "iferror") {
      try {
        return this.eval(argNodes[0], self);
      } catch {
        return argNodes[1] ? this.eval(argNodes[1], self) : null;
      }
    }
    const args = argNodes.map((a) => this.eval(a, self));
    const titleOf = (id: string) => this.host.get(id)?.title ?? id;
    switch (name) {
      case "sum":
        return nums(args).reduce((a, b) => a + b, 0);
      case "avg":
      case "mean": {
        const n = nums(args);
        return n.length ? n.reduce((a, b) => a + b, 0) / n.length : null;
      }
      case "min":
        return nums(args).length ? Math.min(...nums(args)) : null;
      case "max":
        return nums(args).length ? Math.max(...nums(args)) : null;
      case "count":
        return flat(args).filter((v) => v !== null && v !== "").length;
      case "round": {
        const d = args[1] == null ? 0 : num(args[1]);
        const f = 10 ** d;
        return Math.round(num(args[0]) * f) / f;
      }
      case "floor":
        return Math.floor(num(args[0]));
      case "ceil":
        return Math.ceil(num(args[0]));
      case "abs":
        return Math.abs(num(args[0]));
      case "sqrt":
        return Math.sqrt(num(args[0]));
      case "pow":
        return num(args[0]) ** num(args[1]);
      case "number":
        return args[0] === null ? null : num(args[0]);
      case "string":
        return display(args[0], titleOf);
      case "len":
        return Array.isArray(args[0]) ? args[0].length : display(args[0], titleOf).length;
      case "upper":
        return display(args[0], titleOf).toUpperCase();
      case "lower":
        return display(args[0], titleOf).toLowerCase();
      case "trim":
        return display(args[0], titleOf).trim();
      case "concat":
        return flat(args).map((a) => display(a, titleOf)).join("");
      case "join":
        return (Array.isArray(args[0]) ? args[0] : [args[0]]).map((a) => display(a, titleOf)).join(args[1] == null ? ", " : display(args[1]));
      case "contains":
        if (Array.isArray(args[0])) return args[0].some((x) => equal(x, args[1]));
        return display(args[0], titleOf).toLowerCase().includes(display(args[1], titleOf).toLowerCase());
      case "coalesce":
        return args.find((a) => a !== null && a !== "") ?? null;
      case "fixed":
        return num(args[0]).toFixed(args[1] == null ? 2 : num(args[1]));
      case "first":
        return Array.isArray(args[0]) ? (args[0][0] ?? null) : args[0];
      case "last":
        return Array.isArray(args[0]) ? (args[0][args[0].length - 1] ?? null) : args[0];
      case "unique": {
        const seen: Value[] = [];
        for (const v of flat(args)) if (!seen.some((s) => equal(s, v))) seen.push(v);
        return seen;
      }
      case "sort":
        return [...flat([args[0]])].sort((a, b) => (typeof a === "number" && typeof b === "number" ? a - b : display(a, titleOf).localeCompare(display(b, titleOf))));
      case "where": {
        // where(list, "field", value) or where(list, "field") for truthy.
        const list = Array.isArray(args[0]) ? args[0] : [args[0]];
        const field = display(args[1]);
        return list.filter((x) => {
          const v = this.member(x, field, self);
          return args.length > 2 ? equal(v, args[2]) : truthy(v);
        });
      }
      case "notes": {
        if (!this.host.query) throw new ExprError("notes() is not available here");
        return this.host
          .query(display(args[0] ?? ""))
          .filter((n) => n.id !== self.id)
          .map((n) => new NoteValue(n.id));
      }
      case "backlinks":
        return (this.host.referrers?.(self.id) ?? []).map((id) => new NoteValue(id));
      case "link":
        return args[0] instanceof NoteValue ? `[[${titleOf(args[0].id)}]]` : `[[${display(args[0])}]]`;
      case "today":
        return new Date().toISOString().slice(0, 10);
      case "days": {
        const a = Date.parse(display(args[0]));
        const b = args[1] == null ? Date.now() : Date.parse(display(args[1]));
        if (Number.isNaN(a) || Number.isNaN(b)) throw new ExprError("days(from, to?) expects dates", "#TYPE");
        return Math.round((b - a) / 86_400_000);
      }
    }
    throw new ExprError(`Unknown function ${name}()`, "#NAME");
  }
}

function errorText(e: unknown): string {
  if (e instanceof ExprError) return `${e.code}: ${e.message}`;
  return `#ERR: ${e instanceof Error ? e.message : String(e)}`;
}

function toValue(v: FieldValue | undefined): Value {
  if (v === undefined) return null;
  if (Array.isArray(v)) return v.map(toValue);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toValue(x)]));
  return v;
}

export function toPlain(v: Value, titleOf: (id: string) => string): FieldValue {
  if (v instanceof NoteValue) return `[[${titleOf(v.id)}]]`;
  if (Array.isArray(v)) return v.map((x) => toPlain(x, titleOf));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toPlain(x, titleOf)]));
  return v;
}

/** A tiny, side-effect-free expression language for computed fields and {{interpolation}}. */

export type Node =
  | { type: "num"; value: number }
  | { type: "str"; value: string }
  | { type: "bool"; value: boolean }
  | { type: "null" }
  | { type: "ident"; name: string }
  | { type: "ref"; target: string }
  | { type: "member"; object: Node; property: string }
  | { type: "index"; object: Node; index: Node }
  | { type: "call"; name: string; args: Node[] }
  | { type: "list"; items: Node[] }
  | { type: "unary"; op: string; arg: Node }
  | { type: "binary"; op: string; left: Node; right: Node }
  | { type: "cond"; test: Node; then: Node; else: Node };

type Tok = { t: "num" | "str" | "ident" | "ref" | "op" | "eof"; v: string; pos: number };

export class ExprError extends Error {
  constructor(message: string, readonly code = "#ERR") {
    super(message);
  }
}

const OPS = ["**", "==", "!=", "<=", ">=", "&&", "||", "??", "+", "-", "*", "/", "%", "<", ">", "!", "?", ":", "(", ")", "[", "]", ",", "."];

function lex(src: string): Tok[] {
  const toks: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (src.startsWith("[[", i)) {
      const end = src.indexOf("]]", i + 2);
      if (end < 0) throw new ExprError("Unclosed [[note reference]]");
      toks.push({ t: "ref", v: src.slice(i + 2, end).split("|")[0].trim(), pos: i });
      i = end + 2;
      continue;
    }
    const num = /^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/i.exec(src.slice(i));
    if (num) {
      toks.push({ t: "num", v: num[0], pos: i });
      i += num[0].length;
      continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      let s = "";
      while (j < src.length && src[j] !== c) {
        if (src[j] === "\\" && j + 1 < src.length) {
          const n = src[++j];
          s += n === "n" ? "\n" : n === "t" ? "\t" : n;
        } else s += src[j];
        j++;
      }
      if (j >= src.length) throw new ExprError("Unclosed string");
      toks.push({ t: "str", v: s, pos: i });
      i = j + 1;
      continue;
    }
    const id = /^[\p{L}_][\p{L}\p{N}_]*/u.exec(src.slice(i));
    if (id) {
      toks.push({ t: "ident", v: id[0], pos: i });
      i += id[0].length;
      continue;
    }
    const op = OPS.find((o) => src.startsWith(o, i));
    if (!op) throw new ExprError(`Unexpected character '${c}'`);
    toks.push({ t: "op", v: op, pos: i });
    i += op.length;
  }
  toks.push({ t: "eof", v: "", pos: src.length });
  return toks;
}

const BINARY: Record<string, number> = {
  "??": 1, "||": 2, "&&": 3, "==": 4, "!=": 4, "<": 5, "<=": 5, ">": 5, ">=": 5, "+": 6, "-": 6, "*": 7, "/": 7, "%": 7, "**": 9,
};

export function parse(src: string): Node {
  const toks = lex(src);
  let p = 0;
  const peek = () => toks[p];
  const next = () => toks[p++];
  const isOp = (v: string) => peek().t === "op" && peek().v === v;
  const expect = (v: string) => {
    if (!isOp(v)) throw new ExprError(`Expected '${v}' at ${peek().pos}`);
    p++;
  };

  const expr = (minPrec = 0): Node => {
    let left = unary();
    for (;;) {
      const t = peek();
      if (t.t === "op" && t.v === "?" && minPrec === 0) {
        p++;
        const then = expr(0);
        expect(":");
        const els = expr(0);
        left = { type: "cond", test: left, then, else: els };
        continue;
      }
      const prec = t.t === "op" ? BINARY[t.v] : undefined;
      if (prec === undefined || prec < minPrec) break;
      p++;
      const right = expr(t.v === "**" ? prec : prec + 1);
      left = { type: "binary", op: t.v, left, right };
    }
    return left;
  };

  const unary = (): Node => {
    if (isOp("-") || isOp("!") || isOp("+")) {
      const op = next().v;
      return { type: "unary", op, arg: unary() };
    }
    return postfix(primary());
  };

  const postfix = (node: Node): Node => {
    for (;;) {
      if (isOp(".")) {
        p++;
        const t = next();
        if (t.t !== "ident") throw new ExprError(`Expected property name at ${t.pos}`);
        node = { type: "member", object: node, property: t.v };
      } else if (isOp("[")) {
        p++;
        const index = expr();
        expect("]");
        node = { type: "index", object: node, index };
      } else return node;
    }
  };

  const primary = (): Node => {
    const t = next();
    switch (t.t) {
      case "num":
        return { type: "num", value: Number(t.v) };
      case "str":
        return { type: "str", value: t.v };
      case "ref":
        return { type: "ref", target: t.v };
      case "ident": {
        if (t.v === "true" || t.v === "false") return { type: "bool", value: t.v === "true" };
        if (t.v === "null") return { type: "null" };
        if (isOp("(")) {
          p++;
          const args: Node[] = [];
          if (!isOp(")")) {
            do args.push(expr());
            while (isOp(",") && ++p);
          }
          expect(")");
          return { type: "call", name: t.v.toLowerCase(), args };
        }
        return { type: "ident", name: t.v };
      }
      case "op":
        if (t.v === "(") {
          const e = expr();
          expect(")");
          return e;
        }
        if (t.v === "[") {
          const items: Node[] = [];
          if (!isOp("]")) {
            do items.push(expr());
            while (isOp(",") && ++p);
          }
          expect("]");
          return { type: "list", items };
        }
    }
    throw new ExprError(t.t === "eof" ? "Unexpected end of expression" : `Unexpected '${t.v}' at ${t.pos}`);
  };

  const node = expr();
  if (peek().t !== "eof") throw new ExprError(`Unexpected '${peek().v}' at ${peek().pos}`);
  return node;
}

/** Walk an AST, e.g. to collect `[[references]]` for static dependency analysis. */
export function walk(node: Node, fn: (n: Node) => void): void {
  fn(node);
  switch (node.type) {
    case "member":
      return walk(node.object, fn);
    case "index":
      walk(node.object, fn);
      return walk(node.index, fn);
    case "call":
      return node.args.forEach((a) => walk(a, fn));
    case "list":
      return node.items.forEach((a) => walk(a, fn));
    case "unary":
      return walk(node.arg, fn);
    case "binary":
      walk(node.left, fn);
      return walk(node.right, fn);
    case "cond":
      walk(node.test, fn);
      walk(node.then, fn);
      return walk(node.else, fn);
  }
}

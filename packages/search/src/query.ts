export type Op = ":" | "=" | "!=" | ">" | ">=" | "<" | "<=";

export interface Filter {
  key: string;
  op: Op;
  value: string;
  negate: boolean;
}

export interface ParsedQuery {
  /** Free-text terms (for ranking). */
  terms: string[];
  /** Exact phrases from "double quotes". */
  phrases: string[];
  /** Terms prefixed with `-` that must not appear. */
  excluded: string[];
  filters: Filter[];
}

const FILTER = /^(-?)([A-Za-z_][\w.\-]*)(:|!=|>=|<=|=|>|<)(.*)$/s;

function tokenize(q: string): string[] {
  const tokens: string[] = [];
  const re = /(-?[A-Za-z_][\w.\-]*(?::|!=|>=|<=|=|>|<)"[^"]*")|(-?"[^"]*")|(\S+)/g;
  for (const m of q.matchAll(re)) tokens.push(m[0]);
  return tokens;
}

const unquote = (s: string) => (s.length >= 2 && s.startsWith('"') && s.endsWith('"') ? s.slice(1, -1) : s);

/**
 * Query syntax:
 *   pump hydraulic            free text (prefix + fuzzy matched, ranked)
 *   "exact phrase"            phrase must appear
 *   -word                     must not appear
 *   tag:equipment  -tag:old   tag filter (hierarchical: tag:eq matches eq/pumps)
 *   links-to:"Tank T-1"       notes linking to a note    linked-from:X   notes X links to
 *   path:components/          path prefix                title:pump      title contains
 *   has:flow_rate             field present              is:orphan | is:broken | is:redlinked
 *   status:active  flow_rate>=100  owner!=bob   field comparisons
 */
export function parseQuery(q: string): ParsedQuery {
  const out: ParsedQuery = { terms: [], phrases: [], excluded: [], filters: [] };
  for (const tok of tokenize(q)) {
    const f = FILTER.exec(tok);
    if (f && f[4] !== "" && !/^https?$/i.test(f[2])) {
      out.filters.push({ negate: f[1] === "-", key: f[2].toLowerCase(), op: f[3] as Op, value: unquote(f[4]) });
    } else if (tok.startsWith('-"') || (tok.startsWith("-") && tok.length > 1)) {
      out.excluded.push(unquote(tok.slice(1)).toLowerCase());
    } else if (tok.startsWith('"')) {
      const p = unquote(tok).trim();
      if (p) out.phrases.push(p.toLowerCase());
    } else {
      out.terms.push(tok);
    }
  }
  return out;
}

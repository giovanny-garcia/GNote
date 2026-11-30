/** Normalise a note reference for case/spacing-insensitive lookup. */
export function normalizeKey(s: string): string {
  return s
    .normalize("NFKC")
    .trim()
    .toLowerCase()
    .replace(/\.md$/, "")
    .replace(/[\s_\-]+/g, " ");
}

export function slugify(s: string): string {
  const slug = s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "untitled";
}

/** Zettelkasten-style timestamp id: YYYYMMDDHHmmss (UTC). */
export function timestampId(date = new Date()): string {
  return date.toISOString().replace(/[-:T]/g, "").slice(0, 14);
}

export function basename(path: string): string {
  const name = path.split("/").pop() ?? path;
  return name.replace(/\.md$/i, "");
}

export function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Replace inline code spans and fenced code blocks with spaces of equal length so
 * offsets stay valid while syntax inside code is ignored.
 */
export function maskCode(text: string): string {
  const lines = text.split("\n");
  let fence: string | null = null;
  const out = lines.map((line) => {
    const m = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
    if (fence) {
      if (m && m[1][0] === fence[0] && m[1].length >= fence.length) fence = null;
      return " ".repeat(line.length);
    }
    if (m) {
      fence = m[1];
      return " ".repeat(line.length);
    }
    return line.replace(/(`+)([\s\S]*?)\1/g, (s) => " ".repeat(s.length));
  });
  return out.join("\n");
}

export type FieldValue = string | number | boolean | null | FieldValue[] | { [key: string]: FieldValue };
export type Fields = Record<string, FieldValue>;

export interface Position {
  /** Offset into the note body (excluding frontmatter). */
  start: number;
  end: number;
  line: number;
}

export interface WikiLink {
  /** Raw target text, e.g. `Pump P-101` in `[[Pump P-101#Specs|the pump]]`. */
  target: string;
  section?: string;
  label?: string;
  /** `![[...]]` transclusion. */
  embed: boolean;
  /** `body` for links in the text, otherwise the frontmatter field name (typed relation). */
  kind: string;
  position?: Position;
}

export interface Heading {
  level: number;
  text: string;
  slug: string;
  line: number;
}

export interface Note {
  id: string;
  /** Vault-relative POSIX path, e.g. `components/pump-p-101.md`. */
  path: string;
  title: string;
  aliases: string[];
  tags: string[];
  /** Frontmatter, minus nothing: the source of truth for variables. */
  fields: Fields;
  body: string;
  links: WikiLink[];
  headings: Heading[];
  /** Original file contents. */
  raw: string;
}

export interface NoteDraft {
  title: string;
  body?: string;
  fields?: Fields;
  tags?: string[];
  aliases?: string[];
  /** Folder inside the vault, POSIX style. */
  folder?: string;
  id?: string;
}

/** Fields with a dedicated meaning; everything else is user data. */
export const RESERVED_FIELDS = new Set(["id", "title", "aliases", "tags", "created", "updated"]);

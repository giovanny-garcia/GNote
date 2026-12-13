// Keep the YAML and its original line endings when saving edits to the body.
export function splitNoteText(raw: string): { properties: string; body: string } {
  const opening = /^---[ \t]*\r?\n/.exec(raw);
  const closing = opening && /^---[ \t]*(?:\r?\n|$)/m.exec(raw.slice(opening[0].length));
  if (!opening || !closing) return { properties: "", body: raw };

  const end = opening[0].length + closing.index + closing[0].length;
  return { properties: raw.slice(0, end), body: raw.slice(end) };
}

export function joinNoteText(properties: string, body: string): string {
  if (properties && body && !properties.endsWith("\n")) {
    return properties + (properties.includes("\r\n") ? "\r\n" : "\n") + body;
  }
  return properties + body;
}

export function startsWithNoteTitle(body: string, title: string): boolean {
  const start = body.replace(/^(?:[ \t]*\r?\n)*/, "");
  const atx = /^ {0,3}#[ \t]+([^\r\n]+)/.exec(start);
  const setext = /^ {0,3}(\S[^\r\n]*)\r?\n {0,3}=+[ \t]*(?:\r?\n|$)/.exec(start);
  const heading = atx ? atx[1].replace(/[ \t]+#+[ \t]*$/, "") : setext?.[1];
  return heading?.trim() === title;
}

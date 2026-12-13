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

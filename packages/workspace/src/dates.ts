const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const pad = (n: number, w = 2) => String(n).padStart(w, "0");

/** Format a local date with a Moment-style pattern (YYYY MM DD HH mm ss, MMM(M), ddd(d), A); `[text]` is literal. */
export function formatDate(d: Date, pattern: string): string {
  const h12 = d.getHours() % 12 || 12;
  const tokens: Record<string, string> = {
    YYYY: String(d.getFullYear()), YY: pad(d.getFullYear() % 100),
    MMMM: MONTHS[d.getMonth()], MMM: MONTHS[d.getMonth()].slice(0, 3), MM: pad(d.getMonth() + 1), M: String(d.getMonth() + 1),
    DD: pad(d.getDate()), D: String(d.getDate()),
    dddd: DAYS[d.getDay()], ddd: DAYS[d.getDay()].slice(0, 3),
    HH: pad(d.getHours()), H: String(d.getHours()), hh: pad(h12), h: String(h12),
    mm: pad(d.getMinutes()), ss: pad(d.getSeconds()),
    A: d.getHours() < 12 ? "AM" : "PM", a: d.getHours() < 12 ? "am" : "pm",
  };
  return pattern.replace(/\[([^\]]*)\]|YYYY|YY|MMMM|MMM|MM|M|DD|D|dddd|ddd|HH|H|hh|h|mm|ss|A|a/g, (m, literal) => literal ?? tokens[m]);
}

/** Parse `YYYY-MM-DD` as a local date (not UTC); anything else falls back to `new Date(s)`. */
export function parseLocalDate(s?: string): Date {
  if (!s) return new Date();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(s);
  if (Number.isNaN(d.getTime())) throw Object.assign(new Error(`Invalid date: ${s}`), { statusCode: 400 });
  return d;
}

/** Core-template variables: {{title}}, {{date}}, {{time}}, {{date:FORMAT}}, {{time:FORMAT}}. */
export function fillTemplate(text: string, vars: { title: string; date: Date }): string {
  return text.replace(/\{\{\s*(title|date|time)(?::([^}]*))?\s*\}\}/g, (_m, key: string, fmt?: string) => {
    if (key === "title") return vars.title;
    return formatDate(vars.date, fmt?.trim() || (key === "date" ? "YYYY-MM-DD" : "HH:mm"));
  });
}

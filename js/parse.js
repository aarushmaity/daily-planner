// Quick-add grammar (all parts optional except the title):
//   #calc            course: matches a course alias or its name without spaces
//   @lab             type: hw, lab, reading, test, project, research, application, personal, admin
//   ~45m ~1h ~1h30m  estimate
//   x12              how many problems / pages / sections
//   !  or  ?         importance: ! = must, ? = could (default: should)
//   fri, tomorrow 4pm, dec 5 ...   due date (via chrono-node); no time given = 11:59 PM
//
// Example: "hw 12.3 #calc x15 ~45m fri !"

export const TYPES = ['hw', 'lab', 'reading', 'test', 'project', 'research', 'application', 'personal', 'admin'];
export const TYPE_ALIASES = { homework: 'hw', read: 'reading', exam: 'test', quiz: 'test', app: 'application', essay: 'application' };

export function parseQuickAdd(input, courses, chrono, now = new Date()) {
  const out = {
    title: '', course: null, unknownTag: null, type: null,
    estimate_min: null, units: null, importance: 'should', due_at: null, dueText: null,
  };
  let text = ` ${input} `;

  // #course
  text = text.replace(/\s#([\w-]+)(?=\s)/g, (m, tag) => {
    const t = tag.toLowerCase();
    const c = courses.find((c) =>
        (c.aliases || []).some((a) => a.toLowerCase() === t) ||
        c.name.toLowerCase().replace(/\s+/g, '') === t);
    if (c && !out.course) { out.course = c; return ' '; }
    if (!c) out.unknownTag = tag;
    return m;
  });

  // @type
  text = text.replace(/\s@(\w+)(?=\s)/g, (m, word) => {
    const w = word.toLowerCase();
    const type = TYPES.includes(w) ? w : TYPE_ALIASES[w];
    if (type && !out.type) { out.type = type; return ' '; }
    return m;
  });

  // ~estimate: ~45m, ~1h, ~1.5h, ~1h30m
  text = text.replace(/\s~(?:(\d+(?:\.\d+)?)h)?(?:(\d+)m(?:in)?)?(?=\s)/gi, (m, h, min) => {
    if (!h && !min) return m;
    out.estimate_min = Math.round((h ? parseFloat(h) * 60 : 0) + (min ? parseInt(min, 10) : 0));
    return ' ';
  });

  // x12 units
  text = text.replace(/\sx(\d+)(?=\s)/gi, (_m, n) => { out.units = parseInt(n, 10); return ' '; });

  // importance
  text = text.replace(/\s!{1,3}(?=\s)/g, () => { out.importance = 'must'; return ' '; });
  text = text.replace(/\s\?(?=\s)/g, () => { out.importance = 'could'; return ' '; });

  // due date: hide numbers like "12.3" or "7-9" from chrono so section numbers aren't read as dates
  const shielded = text.replace(/\b\d+[.\-]\d+(?:[.\-]\d+)?\b/g, (s) => '_'.repeat(s.length));
  const result = chrono.parse(shielded, now, { forwardDate: true })[0];
  if (result) {
    const d = result.start.date();
    if (!result.start.isCertain('hour')) d.setHours(23, 59, 0, 0);
    out.due_at = d;
    out.dueText = text.slice(result.index, result.index + result.text.length);
    text = text.slice(0, result.index) + ' ' + text.slice(result.index + result.text.length);
  }

  out.title = text.replace(/\s+/g, ' ').trim();
  return out;
}
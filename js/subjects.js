// Subjects (doc O): a colour, an ink and a symbol for each course, plus small shared pieces of markup
// (subject dot, chip, stamp ring) used by Today, the week page, focus and the editor.
// Data Structures has no colour (the course ends this semester), so it, and any course not listed, gets a plain dot.

const ICON_PATHS = {
    calc: '<path d="M15.5 4.2c-1.7-.9-3.6-.1-3.9 2L10.4 17.8c-.3 2.1-2.2 2.9-3.9 2"/>',
    chem: '<path d="M9 3.5h6"/><path d="M10.2 3.5v5.8L5.4 17.6a2 2 0 0 0 1.7 3h9.8a2 2 0 0 0 1.7-3l-4.8-8.3V3.5"/><path d="M7.6 14.5h8.8"/>',
    sewa: '<path d="M12 19.5s-7-4.3-7-9.6A3.9 3.9 0 0 1 12 7.6a3.9 3.9 0 0 1 7 2.3c0 5.3-7 9.6-7 9.6z"/>',
    apps: '<path d="M4.5 19.5l1-4.2L15.8 5a2.1 2.1 0 0 1 3 3L8.6 18.4z"/><path d="M13.8 7l3.2 3.2"/><path d="M12 19.5h7.5"/>',
    plan: '<path d="M14.7 6.3a4 4 0 0 0-5.3 5.2L4.6 16.3a1.9 1.9 0 0 0 2.7 2.7l4.8-4.8a4 4 0 0 0 5.2-5.3l-2.4 2.4-2.3-.4-.4-2.3z"/>',
    fin: '<circle cx="12" cy="12" r="8.2"/><path d="M14.4 9.6c-.5-.9-1.4-1.3-2.4-1.3-1.3 0-2.4.7-2.4 1.8s1 1.5 2.4 1.9 2.4.8 2.4 1.9-1.1 1.8-2.4 1.8c-1 0-1.9-.4-2.4-1.3"/><path d="M12 6.6v1.7M12 15.7v1.7"/>',
};

// tint (row background), dot (the circle), ink (symbol, stamp, text accents), short name, #tag
export const SUBJECTS = {
    calc: { tint: '#FCE4DE', dot: '#F2A99A', ink: '#A8432F', name: 'Calc', tag: 'calc' },
    chem: { tint: '#E3F1E1', dot: '#9DCDA3', ink: '#3B6E38', name: 'Chem', tag: 'chem' },
    sewa: { tint: '#FBF0D2', dot: '#F1CC72', ink: '#8A5F0E', name: 'SEWA', tag: 'sewa' },
    apps: { tint: '#E2ECF8', dot: '#A6C6EC', ink: '#355F95', name: 'Apps', tag: 'apps' },
    plan: { tint: '#EDE4FA', dot: '#C8AFEC', ink: '#654596', name: 'Planner', tag: 'planner' },
    fin:  { tint: '#E5E8FA', dot: '#AEB8EE', ink: '#454FA0', name: 'Fin', tag: 'fin' },
};
export const SUBJECT_ORDER = ['calc', 'chem', 'sewa', 'apps', 'plan', 'fin'];
const PLAIN = { tint: '#F6EFE2', dot: '#EFE6D6', ink: '#7A6F63', name: '', tag: '' };

// which subject a course belongs to, from its aliases or name (no database change needed)
const MATCH = [
    ['calc', /\bcalc/], ['chem', /\bchem/], ['sewa', /\bsewa/], ['apps', /\bapps?\b|\bessay|college/],
    ['plan', /\bplanner/], ['fin', /\bfin\b|finmgmt|financ/],
];
export function subjectOf(course) {
    if (!course) return null;
    const words = [course.name, ...(course.aliases || [])].join(' ').toLowerCase();
    for (const [key, re] of MATCH) if (re.test(words)) return key;
    return null;
}
export const colorsOf = (key) => SUBJECTS[key] || PLAIN;

export function iconSvg(key, color) {
    const s = SUBJECTS[key];
    if (!s) return '';
    return `<svg viewBox="0 0 24 24" fill="none" stroke="${color || s.ink}" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[key]}</svg>`;
}

// the round subject dot with its symbol
export function dot(key, size = 22) {
    const c = colorsOf(key);
    return `<span class="sdot${SUBJECTS[key] ? '' : ' plain'}" style="--sz:${size}px;background:${c.dot}">${iconSvg(key)}</span>`;
}

// a pill with a subject dot
export function chip(key, label, attrs = '') {
    return `<span class="schip" ${attrs}>${dot(key, 22)}${label}</span>`;
}

// the ring-style DONE stamp in the subject's ink, rotated slightly
export function stamp(key, { size = 58, label = 'DONE', rot = -12 } = {}) {
    const c = colorsOf(key);
    return `<span class="stamp" style="--sz:${size}px;--sc:${c.ink};transform:rotate(${rot}deg)" aria-label="Done">${iconSvg(key)}<b>${label}</b></span>`;
}

// CSS custom properties for a row tinted by its subject
export const tintVars = (key) => { const c = colorsOf(key); return `--tint:${c.tint};--dc:${c.dot};--di:${c.ink}`; };

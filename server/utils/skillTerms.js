/**
 * Helpers for working with skill and keyword lists, shared by ATS scoring and
 * skill gap analysis.
 */

// PDF internals that occasionally leak into LLM-extracted skill lists.
const PDF_ARTIFACTS = new Set([
    'pdf', 'reportlab', 'reportlab pdf library', 'ascii85decode', 'flatedecode',
    'type1', 'truetype', 'winansiencoding', 'macromanencoding', 'baseencoding',
    'helvetica', 'helvetica-bold', 'helvetica-oblique', 'courier', 'courier-bold',
    'times-roman', 'times-bold', 'symbol', 'zapfdingbats', 'fontdescriptor',
    'procset', 'imageb', 'imagec', 'imagei', 'xobject', 'extgstate',
    'mediabox', 'cropbox',
]);

// The only one-letter terms worth keeping.
const SINGLE_LETTER_SKILLS = new Set(['c', 'r']);

/**
 * Keep only usable terms: non-empty strings that are not PDF artefacts or
 * hex noise such as "a3f2b1".
 */
function filterGarbageTerms(terms) {
    return terms.filter(term => {
        if (typeof term !== 'string') return false;
        const lower = term.toLowerCase().trim();
        if (lower.length < 2) return SINGLE_LETTER_SKILLS.has(lower);
        if (PDF_ARTIFACTS.has(lower)) return false;
        return !/^(?=.*\d)(?=.*[a-f])[0-9a-f]{6,}$/.test(lower);
    });
}

/**
 * Whole-term, case-insensitive search that tolerates plurals.
 *
 * A plain `includes` reports "Java" in "JavaScript" and "Go" in "MongoDB".
 * `+` and `#` count as part of a term so "C" does not match "C++" or "C#".
 */
function containsTerm(text, term) {
    const trimmed = term.trim();
    if (!trimmed) return false;
    const singular = trimmed.length > 3 ? trimmed.replace(/s$/i, '') : trimmed;
    const escaped = singular.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?<![a-z0-9])${escaped}(?:s|es)?(?![a-z0-9+#])`, 'i').test(text);
}

module.exports = { filterGarbageTerms, containsTerm };

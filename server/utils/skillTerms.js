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

// Well-known skills, for finding them in text without the AI.
const TECH_SKILLS = [
    'javascript', 'typescript', 'python', 'java', 'c++', 'c#', 'go', 'rust', 'ruby', 'php', 'swift', 'kotlin', 'scala',
    'react', 'react native', 'angular', 'vue', 'next.js', 'node.js', 'express', 'django', 'flask', 'spring boot',
    'laravel', 'flutter', 'redux',
    'html', 'css', 'tailwind', 'sass', 'bootstrap',
    'docker', 'kubernetes', 'aws', 'gcp', 'azure', 'terraform', 'ansible', 'jenkins', 'ci/cd',
    'mongodb', 'postgresql', 'mysql', 'redis', 'elasticsearch', 'dynamodb', 'kafka', 'rabbitmq', 'snowflake',
    'git', 'github', 'gitlab', 'jira', 'agile', 'scrum',
    'machine learning', 'deep learning', 'nlp', 'computer vision', 'tensorflow', 'pytorch',
    'rest api', 'graphql', 'microservices', 'serverless', 'oauth',
    'figma', 'sketch', 'adobe xd', 'tableau', 'power bi',
    'linux', 'bash', 'powershell',
];
const SOFT_SKILLS = ['communication', 'leadership', 'problem solving', 'teamwork', 'project management'];

// Other names for the same skill.
const ALIASES = [
    ['postgresql', 'postgres'],
    ['kubernetes', 'k8s'],
    ['aws', 'amazon web services'],
    ['gcp', 'google cloud'],
    ['go', 'golang'],
    ['javascript', 'js'],
    ['typescript', 'ts'],
    ['machine learning', 'ml'],
    ['rest api', 'restful api'],
    ['ci/cd', 'continuous integration'],
];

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

/** Like containsTerm, but also accepts other names and spellings ("NodeJS", "full-stack"). */
function mentionsSkill(text, skill) {
    const simplify = value => value.replace(/\.(?=[a-z])/gi, '').replace(/-/g, ' ');
    const names = ALIASES.find(group => group.includes(skill.toLowerCase().trim())) || [skill];
    return names.some(name => containsTerm(simplify(text), simplify(name)));
}

module.exports = { TECH_SKILLS, SOFT_SKILLS, filterGarbageTerms, containsTerm, mentionsSkill };

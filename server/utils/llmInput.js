/**
 * Centralised input limits for LLM prompts.
 *
 * Uploads are capped at 5 MB, which is far larger than any model context.
 * Every service must clamp document text before interpolating it into a prompt
 * so a large PDF cannot produce a 400/402 from OpenRouter (or an unexpected bill).
 */

const LIMITS = {
    resume: 6000,
    jd: 4000,
    question: 2000,
    historyMessage: 4000,
    personalNotes: 300,
    shortField: 200, // company name, job title
};

/**
 * Truncate a string to `max` characters. Anything that is not a string becomes ''.
 * @param {*} value
 * @param {number} max
 * @returns {string}
 */
function clampText(value, max) {
    if (typeof value !== 'string') return '';
    return value.slice(0, max);
}

module.exports = { LIMITS, clampText };

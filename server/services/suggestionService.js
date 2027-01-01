const { randomUUID } = require('crypto');
const { chatCompletionJson } = require('../utils/llmClient');
const { LIMITS, clampText } = require('../utils/llmInput');
const { TECH_SKILLS, SOFT_SKILLS, mentionsSkill } = require('../utils/skillTerms');
const { logger } = require('../utils/logger');

/**
 * Resume Bullet Suggestion Service
 * Analyzes resume bullets against a JD and generates improvement suggestions.
 * Suggestions that quote or claim something the resume does not say are dropped.
 */

const CONFIDENCE_LEVELS = ['high', 'medium', 'low'];
const CATEGORIES = ['quantification', 'keywords', 'impact', 'clarity', 'relevance'];
const MAX_SUGGESTIONS = 8;
const MAX_ATTEMPTS = 2;

/**
 * Simple Levenshtein-based similarity (0–1).
 * Used to validate that LLM-suggested "original bullets" actually exist in the resume.
 */
function similarity(a, b) {
    const la = a.toLowerCase().trim();
    const lb = b.toLowerCase().trim();

    if (la === lb) return 1;
    if (!la.length || !lb.length) return 0;

    // For performance, skip very long comparisons
    if (la.length > 500 || lb.length > 500) {
        // Fall back to substring check
        return la.includes(lb) || lb.includes(la) ? 0.85 : 0;
    }

    const matrix = [];
    for (let i = 0; i <= lb.length; i++) {
        matrix[i] = [i];
    }
    for (let j = 0; j <= la.length; j++) {
        matrix[0][j] = j;
    }
    for (let i = 1; i <= lb.length; i++) {
        for (let j = 1; j <= la.length; j++) {
            const cost = lb[i - 1] === la[j - 1] ? 0 : 1;
            matrix[i][j] = Math.min(
                matrix[i - 1][j] + 1,
                matrix[i][j - 1] + 1,
                matrix[i - 1][j - 1] + cost
            );
        }
    }
    const maxLen = Math.max(la.length, lb.length);
    return 1 - matrix[lb.length][la.length] / maxLen;
}

/**
 * Check if a bullet exists in the resume text with >= threshold similarity.
 * Tries exact substring match first, then fuzzy line-by-line comparison.
 */
function bulletExistsInResume(bullet, resumeText, threshold = 0.8) {
    // Ignore whitespace differences: PDFs wrap long bullets over several lines,
    // while the LLM quotes them as one.
    const collapse = text => text.toLowerCase().replace(/\s+/g, ' ').trim();
    const cleanBullet = collapse(bullet);

    // Fast path: exact substring
    if (collapse(resumeText).includes(cleanBullet)) return true;

    // Fuzzy match against each line / bullet point in the resume
    const lines = resumeText.split(/[\n\r]+/).filter(l => l.trim().length > 10);
    for (const line of lines) {
        if (similarity(cleanBullet, line.trim()) >= threshold) {
            return true;
        }
    }
    return false;
}

const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];

/** Numbers in a text, as digits: "10K+ users" gives 10000. Skips names such as "D3" and "OAuth2". */
function extractNumbers(text) {
    return [...text.matchAll(/(?<![a-z0-9.])(\d[\d,]*(?:\.\d+)?)\s?([km]\b)?/gi)].map(([, digits, unit]) => {
        const scale = { k: 1e3, m: 1e6 }[unit?.toLowerCase()] || 1;
        return Number(digits.replace(/,/g, '')) * scale;
    });
}

/**
 * List the skills and numbers a rewrite claims although the resume never
 * mentions them. People copy rewrites into real applications, so the prompt
 * alone is not enough of a guarantee.
 */
function findInventedClaims(rewrite, resumeText, missingSkills = []) {
    // Soft skills can be shown without being named, so they are not checked.
    const skills = new Set([...TECH_SKILLS, ...missingSkills.map(skill => skill.toLowerCase())]
        .filter(skill => !SOFT_SKILLS.includes(skill)));
    const inventedSkills = [...skills].filter(skill =>
        mentionsSkill(rewrite, skill) && !mentionsSkill(resumeText, skill));

    const resumeWords = new Set(resumeText.toLowerCase().split(/[^a-z]+/));
    const known = new Set(extractNumbers(resumeText));
    NUMBER_WORDS.forEach((word, value) => resumeWords.has(word) && known.add(value));
    const inventedNumbers = extractNumbers(rewrite).filter(number => !known.has(number)).map(String);

    return [...inventedSkills, ...inventedNumbers];
}

/**
 * Generate resume bullet improvement suggestions via LLM.
 * @param {string} resumeText
 * @param {string} jobDescription
 * @param {string[]} matchedSkills
 * @param {string[]} missingSkills
 * @returns {Promise<{suggestions: Array, totalCount: number, failed: boolean}>}
 *   `failed: true` means there is no usable answer, as opposed to nothing to improve.
 */
async function generateSuggestions(resumeText, jobDescription, matchedSkills = [], missingSkills = []) {
    try {
        const prompt = `You are an expert ATS resume coach and technical recruiter with 15 years of experience.

TASK: Analyze the resume bullet points below and generate improvement suggestions specifically tailored to the provided job description.

RESUME TEXT:
${clampText(resumeText, LIMITS.resume)}

JOB DESCRIPTION:
${clampText(jobDescription, LIMITS.jd)}

ALREADY MATCHED SKILLS (do not focus on these): ${matchedSkills.slice(0, 50).join(', ')}
SKILLS THE RESUME DOES NOT SHOW (never claim these in a rewrite): ${missingSkills.slice(0, 50).join(', ')}

INSTRUCTIONS:
1. Identify the 5–8 weakest resume bullet points relative to this specific JD.
2. For each bullet, provide a rewritten version that:
   - Says only what the resume already supports, in clearer and stronger words
   - Uses the JD's wording for things the candidate has really done
   - Uses strong action verbs
   - Is concise (max 2 lines)
3. Assign a confidence score: "high" (clear improvement), "medium" (subjective), "low" (small gain).
4. Assign a category: quantification | keywords | impact | clarity | relevance

HONESTY RULES (the candidate will send this to employers):
- Never add a skill, tool, technology, method, duty, result or number that the resume does not mention.
- Do not inflate: no added automation, scale, quality or results unless the resume states them.
- Never estimate numbers. Where a figure would help, write a placeholder for the candidate to fill in, such as "[X%]" or "[number of users]".
- If a skill from the JD is missing, say so in "reason" and suggest adding it only if the candidate has it. Never put notes or advice in "rewrittenBullet".

STRICT OUTPUT FORMAT — return only valid JSON, no markdown, no explanation:
{
  "suggestions": [
    {
      "id": "1",
      "originalBullet": "exact text from resume",
      "reason": "one sentence explanation",
      "rewrittenBullet": "improved version",
      "confidence": "high",
      "category": "keywords"
    }
  ]
}`;

        const messages = [
            { role: 'system', content: 'You are a resume optimization expert. You never invent facts about the candidate. Return only valid JSON.' },
            { role: 'user', content: prompt }
        ];
        const isText = value => typeof value === 'string' && value.trim().length > 0;

        for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
            const parsed = await chatCompletionJson({ messages, temperature: 0.4 });

            // The quoted bullet must really be in the resume.
            const quoted = parsed.suggestions.filter(s =>
                [s.originalBullet, s.rewrittenBullet, s.reason].every(isText) &&
                bulletExistsInResume(s.originalBullet, resumeText));
            const invented = new Set();
            const honest = quoted.filter(s => {
                const claims = findInventedClaims(s.rewrittenBullet, resumeText, missingSkills);
                claims.forEach(claim => invented.add(claim));
                return claims.length === 0;
            });

            if (honest.length > 0 || quoted.length === 0) {
                const suggestions = honest.slice(0, MAX_SUGGESTIONS).map(s => ({
                    id: randomUUID(),
                    originalBullet: s.originalBullet,
                    reason: s.reason,
                    rewrittenBullet: s.rewrittenBullet,
                    confidence: CONFIDENCE_LEVELS.includes(s.confidence) ? s.confidence : 'medium',
                    category: CATEGORIES.includes(s.category) ? s.category : 'clarity',
                    accepted: false
                }));
                return { suggestions, totalCount: suggestions.length, failed: false };
            }

            messages.push({
                role: 'user',
                content: `Your previous answer was rejected: its rewrites claimed things the resume does not say (${[...invented].join(', ')}). Answer again in the same JSON format and follow the honesty rules.`
            });
        }
        throw new Error('Every suggestion claimed something the resume does not say');
    } catch (error) {
        logger.error({ err: error }, 'Suggestion generation error');
        return { suggestions: [], totalCount: 0, failed: true };
    }
}

module.exports = { generateSuggestions, findInventedClaims, bulletExistsInResume, similarity };

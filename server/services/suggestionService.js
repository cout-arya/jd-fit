const { randomUUID } = require('crypto');
const { chatCompletionJson } = require('../utils/llmClient');
const { LIMITS, clampText } = require('../utils/llmInput');
const { logger } = require('../utils/logger');

/**
 * Resume Bullet Suggestion Service
 * Analyzes resume bullets against a JD and generates improvement suggestions
 * with hallucination validation.
 */

const CONFIDENCE_LEVELS = ['high', 'medium', 'low'];
const CATEGORIES = ['quantification', 'keywords', 'impact', 'clarity', 'relevance'];
const MAX_SUGGESTIONS = 8;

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

/**
 * Generate resume bullet improvement suggestions via LLM.
 * @param {string} resumeText
 * @param {string} jobDescription
 * @param {string[]} matchedSkills
 * @param {string[]} missingSkills
 * @returns {Promise<{suggestions: Array, totalCount: number, failed: boolean}>}
 *   `failed: true` means the LLM call failed, as opposed to finding nothing to improve.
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
MISSING/WEAK SKILLS (prioritize gaps): ${missingSkills.slice(0, 50).join(', ')}

INSTRUCTIONS:
1. Identify the 5–8 weakest resume bullet points relative to this specific JD.
2. For each bullet, provide a rewritten version that:
   - Incorporates relevant JD keywords naturally
   - Adds quantifiable impact where plausible (use realistic estimates if none exist, mark with "[estimated]")
   - Uses strong action verbs
   - Is concise (max 2 lines)
3. Assign a confidence score: "high" (clear improvement), "medium" (subjective), "low" (speculative rewrite).
4. Assign a category: quantification | keywords | impact | clarity | relevance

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

        const parsed = await chatCompletionJson({
            messages: [
                { role: 'system', content: 'You are a resume optimization expert. Return only valid JSON.' },
                { role: 'user', content: prompt }
            ],
            temperature: 0.4
        });

        const isText = value => typeof value === 'string' && value.trim().length > 0;
        const suggestions = parsed.suggestions
            // Hallucination check: the quoted bullet must really be in the resume.
            .filter(s => [s.originalBullet, s.rewrittenBullet, s.reason].every(isText) &&
                bulletExistsInResume(s.originalBullet, resumeText))
            .slice(0, MAX_SUGGESTIONS)
            .map(s => ({
                id: randomUUID(),
                originalBullet: s.originalBullet,
                reason: s.reason,
                rewrittenBullet: s.rewrittenBullet,
                confidence: CONFIDENCE_LEVELS.includes(s.confidence) ? s.confidence : 'medium',
                category: CATEGORIES.includes(s.category) ? s.category : 'clarity',
                accepted: false
            }));

        return { suggestions, totalCount: suggestions.length, failed: false };
    } catch (error) {
        logger.error({ err: error }, 'Suggestion generation error');
        return { suggestions: [], totalCount: 0, failed: true };
    }
}

module.exports = { generateSuggestions, bulletExistsInResume, similarity };

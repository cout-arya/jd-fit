const { chatCompletionJson } = require('../utils/llmClient');
const { LIMITS, clampText } = require('../utils/llmInput');
const { filterGarbageTerms, containsTerm } = require('../utils/skillTerms');
const { logger } = require('../utils/logger');

/**
 * Skill Gap Analysis Service
 * Extracts skills from resume & JD, categorizes matches, and generates suggestions.
 */

// ─── Skill Extraction ───────────────────────────────────────────────────────

/**
 * Extract skills from text using LLM.
 * @param {string} text - Document text (resume or JD).
 * @param {string} docType - 'resume' or 'jd'.
 * @returns {Promise<{skills: string[], failed: boolean}>}
 */
async function extractSkills(text, docType) {
    try {
        const skills = await chatCompletionJson({
            messages: [
                {
                    role: 'system',
                    content: `You are a skill extraction engine. Output ONLY a JSON array of skill strings. No explanations, no markdown.

IMPORTANT: Only extract REAL professional skills, tools, technologies, and competencies.
NEVER include PDF metadata, font names (Helvetica, Courier, Times-Roman), encoding types (WinAnsiEncoding, ASCII85Decode, FlateDecode), document structure terms (ProcSet, ImageB, ImageC, ImageI, ReportLab, XObject), or file format terms.`
                },
                {
                    role: 'user',
                    content: `Extract all technical skills, tools, frameworks, programming languages, soft skills, and domain expertise from this ${docType === 'jd' ? 'job description' : 'resume'}. Return a JSON array of strings.

Text:
${clampText(text, LIMITS[docType])}`
                }
            ],
            temperature: 0.1
        });
        return { skills: filterGarbageTerms(skills), failed: false };
    } catch (error) {
        logger.error({ err: error }, `Skill extraction error (${docType})`);
        return { skills: fallbackSkillExtraction(text), failed: true };
    }
}

/**
 * Fallback skill extraction using pattern matching.
 */
function fallbackSkillExtraction(text) {
    const commonSkills = [
        'javascript', 'typescript', 'python', 'java', 'c++', 'c#', 'go', 'rust', 'ruby', 'php', 'swift', 'kotlin',
        'react', 'angular', 'vue', 'next.js', 'node.js', 'express', 'django', 'flask', 'spring boot',
        'html', 'css', 'tailwind', 'sass', 'bootstrap',
        'docker', 'kubernetes', 'aws', 'gcp', 'azure', 'terraform', 'jenkins', 'ci/cd',
        'mongodb', 'postgresql', 'mysql', 'redis', 'elasticsearch', 'dynamodb',
        'git', 'github', 'gitlab', 'jira', 'agile', 'scrum',
        'machine learning', 'deep learning', 'nlp', 'computer vision', 'tensorflow', 'pytorch',
        'rest api', 'graphql', 'microservices', 'serverless', 'oauth',
        'figma', 'sketch', 'adobe xd',
        'linux', 'bash', 'powershell',
        'communication', 'leadership', 'problem solving', 'teamwork', 'project management'
    ];

    return commonSkills.filter(skill => containsTerm(text, skill));
}

// ─── Skill Matching & Categorization ────────────────────────────────────────

/**
 * Use LLM to categorize JD skills against resume skills.
 * @returns {Promise<{matched: string[], partial: Array, missing: string[], failed: boolean}>}
 */
async function categorizeSkills(jdSkills, resumeSkills) {
    try {
        const { matched, partial, missing } = await chatCompletionJson({
            messages: [
                {
                    role: 'system',
                    content: `You are a skill matching engine. Compare job description skills against resume skills and categorize them.
Output ONLY valid JSON with this exact structure:
{
  "matched": ["skill1", "skill2"],
  "partial": [{"jdSkill": "required skill", "resumeSkill": "similar skill found"}],
  "missing": ["missing_skill1", "missing_skill2"]
}

Rules:
- "matched": JD skill is clearly present in the resume (exact or very close match)
- "partial": JD skill is partially matched — the resume has a related but not identical skill
- "missing": JD skill has no match at all in the resume
No explanations. Output ONLY JSON.`
                },
                {
                    role: 'user',
                    content: `JD Skills: ${JSON.stringify(jdSkills)}

Resume Skills: ${JSON.stringify(resumeSkills)}

Categorize each JD skill.`
                }
            ],
            temperature: 0.1
        });
        if (![matched, partial, missing].every(Array.isArray)) {
            throw new Error('The AI returned an unexpected format');
        }
        const isString = value => typeof value === 'string';
        return {
            matched: matched.filter(isString),
            partial,
            missing: missing.filter(isString),
            failed: false
        };
    } catch (error) {
        logger.error({ err: error }, 'Skill categorization error');
        // Fallback: simple string matching
        return { ...fallbackCategorization(jdSkills, resumeSkills), failed: true };
    }
}

/**
 * Fallback categorization using simple string matching.
 */
function fallbackCategorization(jdSkills, resumeSkills) {
    const resumeLower = resumeSkills.map(s => s.toLowerCase());
    const matched = [];
    const partial = [];
    const missing = [];

    for (const jdSkill of jdSkills) {
        const jdLower = jdSkill.toLowerCase();

        if (resumeLower.includes(jdLower)) {
            matched.push(jdSkill);
        } else {
            // Check for partial match
            const partialMatch = resumeSkills.find(rs =>
                rs.toLowerCase().includes(jdLower) ||
                jdLower.includes(rs.toLowerCase())
            );

            if (partialMatch) {
                partial.push({ jdSkill, resumeSkill: partialMatch });
            } else {
                missing.push(jdSkill);
            }
        }
    }

    return { matched, partial, missing };
}

// ─── Suggestion Generation ──────────────────────────────────────────────────

/**
 * Add an improvement suggestion to every missing skill.
 * Skills the LLM skips, or all of them if the call fails, get generic advice.
 * @param {string[]} missingSkills - Array of missing skill names.
 * @returns {Promise<Array<{skill: string, suggestion: string}>>}
 */
async function addSuggestions(missingSkills) {
    if (!missingSkills.length) return [];

    const suggestionsBySkill = new Map();
    try {
        const results = await chatCompletionJson({
            messages: [
                {
                    role: 'system',
                    content: `You are a career advisor. For each missing skill, provide a specific, actionable suggestion on how to add it to a resume.
Output ONLY a JSON array with objects having "skill" and "suggestion" keys.
Keep suggestions concise (1-2 sentences) and practical.
No markdown, no explanations outside the JSON.`
                },
                {
                    role: 'user',
                    content: `Generate resume improvement suggestions for these missing skills: ${JSON.stringify(missingSkills)}`
                }
            ],
            temperature: 0.4,
            maxTokens: 2500
        });
        for (const { skill, suggestion } of results) {
            suggestionsBySkill.set(String(skill).toLowerCase(), suggestion);
        }
    } catch (error) {
        logger.error({ err: error }, 'Suggestion generation error');
    }

    return missingSkills.map(skill => ({
        skill,
        suggestion: suggestionsBySkill.get(skill.toLowerCase()) ||
            `Consider gaining experience with ${skill} through online courses, personal projects, or certifications, and add it to your resume.`
    }));
}

// ─── Main Analysis Function ─────────────────────────────────────────────────

/**
 * Perform complete skill gap analysis between resume and job description.
 * `degraded: true` means an AI step failed and simple text matching was used,
 * so callers should not cache the result.
 * @param {string} resumeText - Resume text content.
 * @param {string} jdText - Job description text content.
 * @returns {Promise<Object>} Skill gap analysis result.
 */
async function analyzeSkillGap(resumeText, jdText) {
    const [jd, resume] = await Promise.all([
        extractSkills(jdText, 'jd'),
        extractSkills(resumeText, 'resume')
    ]);

    // Keep the comparison prompt bounded regardless of document length.
    const jdSkills = jd.skills.slice(0, 80);
    const resumeSkills = resume.skills.slice(0, 120);

    const { matched, partial, missing, failed } = await categorizeSkills(jdSkills, resumeSkills);
    const matchRate = Math.round((matched.length / Math.max(jdSkills.length, 1)) * 100);

    return {
        matched,
        partial,
        missing: await addSuggestions(missing),
        meta: {
            totalJDSkills: jdSkills.length,
            totalResumeSkills: resumeSkills.length,
            matchRate: Math.min(100, matchRate)
        },
        degraded: jd.failed || resume.failed || failed
    };
}

module.exports = { analyzeSkillGap };

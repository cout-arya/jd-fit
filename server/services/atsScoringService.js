const { cosineSimilarity } = require('../utils/vectorStore');
const { chatCompletion, chatCompletionJson, createEmbeddings } = require('../utils/llmClient');
const { LIMITS, clampText } = require('../utils/llmInput');
const { filterGarbageTerms, containsTerm } = require('../utils/skillTerms');
const { logger } = require('../utils/logger');

/**
 * ATS Scoring Service
 *
 * Multi-dimensional resume-to-JD scoring across 5 weighted dimensions:
 *   - Keyword Match        (25%) — Hard skill & tool keyword overlap
 *   - Semantic Alignment   (30%) — Embedding-based contextual similarity
 *   - Experience Relevance (20%) — LLM-judged role/responsibility fit
 *   - Formatting Quality   (15%) — Structure, sections, readability
 *   - Quantifiable Impact  (10%) — Metrics, numbers, achievements
 *
 * Each AI-backed step returns `failed: true` when it had to use a fallback.
 */

// ─── 1. Keyword Match (25%) ─────────────────────────────────────────────────

async function extractKeywordsFromJD(jdText) {
    try {
        const keywords = await chatCompletionJson({
            messages: [
                {
                    role: 'system',
                    content: `You are a keyword extraction engine for ATS resume scanning.
Extract ONLY real professional skills, tools, technologies, certifications, and qualifications.

NEVER include: PDF metadata, font names (Helvetica, Courier), encoding names, 
file format terms (ASCII85Decode, FlateDecode), or document structure terms.

Output ONLY a JSON array of strings. No explanations, no markdown.`
                },
                {
                    role: 'user',
                    content: `Extract 15-30 important keywords from this job description. Include:
- Technical skills (languages, frameworks, tools)
- Soft skills (leadership, communication)
- Domain expertise (cloud, ML, finance)
- Certifications or degrees mentioned
- Methodologies (Agile, Scrum, CI/CD)

Job Description:
${clampText(jdText, LIMITS.jd)}`
                }
            ],
            temperature: 0.1
        });
        return { keywords: filterGarbageTerms(keywords), failed: false };
    } catch (error) {
        logger.error({ err: error }, 'Keyword extraction error');
        return { keywords: fallbackKeywordExtraction(jdText), failed: true };
    }
}

function fallbackKeywordExtraction(text) {
    const stopWords = new Set([
        'the', 'a', 'an', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
        'have', 'has', 'had', 'do', 'does', 'did', 'will', 'shall', 'would',
        'should', 'may', 'might', 'must', 'can', 'could', 'to', 'of', 'in',
        'for', 'on', 'with', 'at', 'by', 'from', 'as', 'into', 'through',
        'and', 'or', 'but', 'not', 'no', 'nor', 'so', 'yet', 'both', 'either',
        'neither', 'each', 'every', 'all', 'any', 'few', 'more', 'most', 'other',
        'some', 'such', 'than', 'too', 'very', 'just', 'about', 'above', 'after',
        'before', 'between', 'during', 'that', 'this', 'these', 'those', 'it',
        'its', 'we', 'our', 'you', 'your', 'they', 'their', 'them', 'he', 'she',
        'him', 'her', 'his', 'who', 'what', 'which', 'when', 'where', 'how',
        'work', 'working', 'experience', 'role', 'team', 'ability', 'strong',
        'required', 'preferred', 'including', 'also', 'well', 'using', 'used'
    ]);

    const words = text
        .toLowerCase()
        .replace(/[^a-z0-9\s+#.]/g, ' ')
        .split(/\s+/)
        .map(word => word.replace(/\.+$/, '')); // sentence-ending dots
    const freq = {};

    for (const word of words) {
        if (word.length > 2 && !stopWords.has(word)) {
            freq[word] = (freq[word] || 0) + 1;
        }
    }

    return Object.entries(freq)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 25)
        .map(([word]) => word);
}

/**
 * Lowercase and unify separators so spelling variants compare equal:
 * "Node.js" → "node", "front-end" → "front end", "CI/CD" → "ci cd".
 */
function normalizeForMatching(text) {
    return text
        .toLowerCase()
        .replace(/[-/]/g, ' ')
        .replace(/\./g, '')
        .replace(/js\b/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * Match one word, or its stem for longer words
 * (e.g. "containerization" matches "container").
 */
function matchesWord(normalizedResume, word) {
    if (containsTerm(normalizedResume, word)) return true;
    const stem = word.slice(0, Math.min(word.length - 2, 6));
    return /^[a-z]{4,}$/.test(stem) && new RegExp(`\\b${stem}`).test(normalizedResume);
}

/**
 * Calculate keyword match score.
 * A keyword matches as a whole term, or when each of its words (or stems) is in
 * the resume. "React.js" matches "React", but "Java" does not match "JavaScript".
 */
function calculateKeywordScore(keywords, resumeText) {
    const normalizedResume = normalizeForMatching(resumeText);
    const matchedKeywords = [];
    const missingKeywords = [];

    for (const keyword of keywords) {
        const words = normalizeForMatching(keyword).split(' ').filter(Boolean);
        const isMatch = containsTerm(resumeText, keyword) ||
            (words.length > 0 && words.every(word => matchesWord(normalizedResume, word)));
        (isMatch ? matchedKeywords : missingKeywords).push(keyword);
    }

    const score = Math.round((matchedKeywords.length / Math.max(keywords.length, 1)) * 25);
    return { score, matchedKeywords, missingKeywords };
}

// ─── 2. Semantic Alignment (30%) ────────────────────────────────────────────

async function calculateSemanticScore(resumeText, jdText) {
    try {
        // Chunk the resume into sections for more granular comparison
        const resumeChunks = chunkText(resumeText, 500);
        const jdChunks = chunkText(jdText, 500);

        // Get embeddings
        const allTexts = [...resumeChunks, ...jdChunks];
        const embeddings = await createEmbeddings(allTexts);

        const resumeEmbeddings = embeddings.slice(0, resumeChunks.length);
        const jdEmbeddings = embeddings.slice(resumeChunks.length);

        // Calculate best-match similarity for each JD chunk
        let totalSim = 0;
        for (const jdEmb of jdEmbeddings) {
            let bestSim = 0;
            for (const resEmb of resumeEmbeddings) {
                const sim = cosineSimilarity(resEmb, jdEmb);
                bestSim = Math.max(bestSim, sim);
            }
            totalSim += bestSim;
        }

        const avgSimilarity = totalSim / Math.max(jdEmbeddings.length, 1);

        // Map 0.3–0.85 range to 0–30 (realistic similarity range)
        const normalizedScore = Math.max(0, Math.min(1, (avgSimilarity - 0.3) / 0.55));
        const score = Math.round(normalizedScore * 30);

        return { score, similarity: Math.round(avgSimilarity * 100) / 100, failed: false };
    } catch (error) {
        logger.error({ err: error }, 'Semantic similarity error');
        return { score: 0, similarity: 0, failed: true };
    }
}

function chunkText(text, chunkSize = 500) {
    const words = text.split(/\s+/);
    const chunks = [];
    for (let i = 0; i < words.length; i += chunkSize) {
        chunks.push(words.slice(i, i + chunkSize).join(' '));
    }
    return chunks.length > 0 ? chunks : [text];
}

// ─── 3. Experience Relevance (20%) ──────────────────────────────────────────

async function calculateExperienceRelevance(resumeText, jdText) {
    try {
        const result = await chatCompletionJson({
            messages: [
                {
                    role: 'system',
                    content: `You are an expert recruiter evaluating resume-to-job-description fit.
Score the candidate's EXPERIENCE RELEVANCE on a scale of 0-20.

Consider:
- Do their past roles/responsibilities align with the JD requirements?
- Is their seniority level appropriate?
- Do they have domain experience mentioned in the JD?
- Do they have relevant project experience?

Output ONLY a JSON object: {"score": <0-20>, "reasoning": "<1 sentence>"}`
                },
                {
                    role: 'user',
                    content: `Resume (first 2000 chars):
${resumeText.substring(0, 2000)}

Job Description (first 2000 chars):
${jdText.substring(0, 2000)}

Rate experience relevance (0-20).`
                }
            ],
            temperature: 0.2
        });

        const score = Math.round(Number(result.score));
        if (!Number.isFinite(score)) throw new Error('The AI returned no usable score');
        return {
            score: Math.min(20, Math.max(0, score)),
            reasoning: result.reasoning || '',
            failed: false
        };
    } catch (error) {
        logger.error({ err: error }, 'Experience relevance error');
        return { score: 10, reasoning: 'Unable to evaluate — default score applied.', failed: true };
    }
}

// ─── 4. Formatting Quality (15%) ────────────────────────────────────────────

function calculateFormattingScore(resumeText) {
    let score = 0;
    const checks = {};

    // Check for key resume sections (3 pts each, max 9)
    const sections = [
        { name: 'skillsSection', pattern: /\b(skills|technical skills|core competencies|technologies|proficiencies)\b/i },
        { name: 'experienceSection', pattern: /\b(experience|work experience|professional experience|employment|work history)\b/i },
        { name: 'educationSection', pattern: /\b(education|academic|qualification|degree|university|college)\b/i }
    ];

    for (const { name, pattern } of sections) {
        checks[name] = pattern.test(resumeText);
        if (checks[name]) score += 3;
    }

    // Check for contact info (3 pts)
    const hasEmail = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/.test(resumeText);
    const hasPhone = /\+?\d[\d\-\s]{7,}\d/.test(resumeText);
    checks.contactInfo = hasEmail || hasPhone;
    if (checks.contactInfo) score += 3;

    // Check for bullet points / structured content (3 pts)
    const lines = resumeText.split('\n').filter(line => line.trim());
    const bulletLines = lines.filter(line => /^\s*(?:[•‣◦⁃∙●▪]|[-–*]\s|\d+[.)\]]\s)/.test(line));
    checks.bulletPoints = bulletLines.length / Math.max(lines.length, 1) > 0.1;
    if (checks.bulletPoints) score += 3;

    return { score, checks };
}

// ─── 5. Quantifiable Impact (10%) ───────────────────────────────────────────

function calculateImpactScore(resumeText) {
    let score = 0;
    const details = {};

    // Check for numbers/percentages indicating quantified achievements
    const percentMatches = resumeText.match(/\d+\s*%/g) || [];
    const dollarMatches = resumeText.match(/\$[\d,]+[kKmMbB]?/g) || [];

    // Action verbs that indicate measurable impact
    const impactVerbs = [
        'increased', 'decreased', 'improved', 'reduced', 'achieved',
        'delivered', 'generated', 'saved', 'grew', 'launched',
        'built', 'developed', 'designed', 'implemented', 'automated',
        'led', 'managed', 'mentored', 'optimized', 'scaled',
        'streamlined', 'accelerated', 'consolidated', 'transformed'
    ];
    const resumeLower = resumeText.toLowerCase();
    const verbCount = impactVerbs.filter(v => resumeLower.includes(v)).length;

    // Score: quantified metrics (up to 5 pts)
    const metricCount = percentMatches.length + dollarMatches.length;
    if (metricCount >= 5) score += 5;
    else if (metricCount >= 3) score += 4;
    else if (metricCount >= 1) score += 2;

    details.quantifiedMetrics = metricCount;

    // Score: action verbs (up to 5 pts)
    if (verbCount >= 8) score += 5;
    else if (verbCount >= 5) score += 4;
    else if (verbCount >= 3) score += 3;
    else if (verbCount >= 1) score += 1;

    details.actionVerbs = verbCount;

    return { score, details };
}

// ─── Summary Generation ─────────────────────────────────────────────────────

async function generateSummary(totalScore, breakdown, keywordData, experienceData, impactData) {
    try {
        return await chatCompletion({
            messages: [
                {
                    role: 'system',
                    content: 'You are an ATS expert. Write a concise 2-3 sentence summary. Be specific and actionable. No markdown.'
                },
                {
                    role: 'user',
                    content: `ATS Score Breakdown (total ${totalScore}/100):
- Keyword Match: ${breakdown.keywordMatch}/25 (matched: ${keywordData.matchedKeywords.length}, missing: ${keywordData.missingKeywords.length})
- Semantic Alignment: ${breakdown.semanticAlignment}/30
- Experience Relevance: ${breakdown.experienceRelevance}/20 — ${experienceData.reasoning}
- Formatting: ${breakdown.formatting}/15
- Quantifiable Impact: ${breakdown.quantifiableImpact}/10 (${impactData.details.quantifiedMetrics} metrics, ${impactData.details.actionVerbs} action verbs)

Top missing keywords: ${keywordData.missingKeywords.slice(0, 8).join(', ')}
Top matched keywords: ${keywordData.matchedKeywords.slice(0, 8).join(', ')}

Write a helpful, specific summary of this resume's ATS performance and top 2-3 improvements to make.`
                }
            ],
            temperature: 0.3
        });
    } catch (error) {
        logger.error({ err: error }, 'Summary generation error');
        if (totalScore >= 75) return 'Strong match. Your resume aligns well with the job description across keywords, experience, and skills.';
        if (totalScore >= 50) return `Moderate match (${totalScore}/100). Focus on adding missing keywords: ${keywordData.missingKeywords.slice(0, 5).join(', ')}.`;
        return `Low match (${totalScore}/100). Significant gaps in keywords and experience. Prioritize: ${keywordData.missingKeywords.slice(0, 5).join(', ')}.`;
    }
}

// ─── Main Scoring Function ──────────────────────────────────────────────────

/**
 * Score a resume against a job description.
 * `degraded: true` means an AI step failed and the score is only an estimate,
 * so callers should not cache it.
 */
async function calculateATSScore(resumeText, jdText) {
    // Run independent analyses in parallel
    const [keywordExtraction, semantic, experience] = await Promise.all([
        extractKeywordsFromJD(jdText),
        calculateSemanticScore(resumeText, jdText),
        calculateExperienceRelevance(resumeText, jdText)
    ]);

    const keyword = calculateKeywordScore(keywordExtraction.keywords, resumeText);
    const formatting = calculateFormattingScore(resumeText);
    const impact = calculateImpactScore(resumeText);

    const breakdown = {
        keywordMatch: keyword.score,
        semanticAlignment: semantic.score,
        experienceRelevance: experience.score,
        formatting: formatting.score,
        quantifiableImpact: impact.score
    };
    const totalScore = Object.values(breakdown).reduce((sum, value) => sum + value, 0);

    return {
        score: totalScore,
        breakdown,
        details: {
            matchedKeywords: keyword.matchedKeywords,
            missingKeywords: keyword.missingKeywords,
            semanticSimilarity: semantic.similarity,
            formattingChecks: formatting.checks,
            experienceReasoning: experience.reasoning,
            impactMetrics: impact.details
        },
        summary: await generateSummary(totalScore, breakdown, keyword, experience, impact),
        degraded: keywordExtraction.failed || semantic.failed || experience.failed
    };
}

module.exports = { calculateATSScore, calculateKeywordScore, calculateFormattingScore };

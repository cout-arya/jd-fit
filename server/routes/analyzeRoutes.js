const express = require('express');
const router = express.Router();
const authMiddleware = require('../middleware/authMiddleware');
const Session = require('../models/Session');
const { getOwnedSession, getSessionTexts, saveResults } = require('../services/sessionService');
const { calculateATSScore } = require('../services/atsScoringService');
const { analyzeSkillGap } = require('../services/skillGapService');
const { generateInterviewQuestions } = require('../services/interviewPrepService');
const { generateSuggestions } = require('../services/suggestionService');
const { getAnalysisCache, setAnalysisCache, TYPES } = require('../utils/analysisCache');
const { logger } = require('../utils/logger');

// Protect all analysis routes
router.use(authMiddleware);

/**
 * GET /api/analyze/cached/:sessionId
 * Return all saved results for a session (instant, no LLM calls).
 */
router.get('/cached/:sessionId', async (req, res) => {
    try {
        const session = await getOwnedSession(req.params.sessionId, req.user.id);
        if (!session) {
            return res.status(404).json({ error: 'Session not found or access denied' });
        }

        // Opening a session moves it to the top of the history.
        await Session.updateOne({ _id: session._id }, { lastActiveAt: new Date() });

        res.json({
            atsData: session.cachedAtsData,
            skillGapData: session.cachedSkillGapData,
            interviewData: session.cachedInterviewData,
            suggestionsData: session.suggestions.length > 0 ? { suggestions: session.suggestions } : null,
            coverLetter: session.coverLetter,
            conversationHistory: session.conversationHistory.map(({ role, content }) => ({ role, content })),
        });
    } catch (error) {
        logger.error({ err: error }, 'Cached data fetch error');
        res.status(500).json({ error: 'Failed to fetch cached data' });
    }
});

/**
 * Build a handler for a cached analysis.
 * Cache hierarchy: Redis → MongoDB → generate via LLM and save to both.
 * Body: { sessionId, forceRefresh? }
 *
 * @param {Object} config
 * @param {string} config.type - Redis cache type
 * @param {string} config.field - Session field holding the saved result
 * @param {(resumeText: string, jdText: string) => Promise<Object>} config.generate
 * @param {string} config.failureMessage
 */
function createAnalysisHandler({ type, field, generate, failureMessage }) {
    return async (req, res) => {
        try {
            const { sessionId, forceRefresh } = req.body;
            if (!sessionId) {
                return res.status(400).json({ error: 'Session ID is required' });
            }

            // Verifies ownership, so it must run before any cache lookup.
            const texts = await getSessionTexts(sessionId, req.user.id);
            if (!texts) {
                return res.status(404).json({ error: 'Session not found or access denied' });
            }

            const { resumeText, jdText, docIds } = texts;
            if (!resumeText || !jdText) {
                return res.status(400).json({
                    error: 'Both resume and job description must be uploaded first'
                });
            }

            if (!forceRefresh) {
                const cached = await getAnalysisCache(sessionId, type);
                if (cached) return res.json(cached);

                const saved = await Session.findOne({ sessionId }).select(field).lean();
                if (saved?.[field]) {
                    // Backfill Redis for faster subsequent reads
                    await setAnalysisCache(sessionId, type, saved[field]);
                    return res.json(saved[field]);
                }
            }

            const result = await generate(resumeText, jdText);

            // Don't save estimates made while the AI was unavailable, so the next
            // visit tries again.
            if (!result.degraded && await saveResults(sessionId, docIds, { [field]: result })) {
                await setAnalysisCache(sessionId, type, result);
            }

            res.json(result);
        } catch (error) {
            logger.error({ err: error }, failureMessage);
            res.status(500).json({ error: failureMessage });
        }
    };
}

/** POST /api/analyze/score — ATS score for resume vs job description. */
router.post('/score', createAnalysisHandler({
    type: TYPES.ats,
    field: 'cachedAtsData',
    generate: calculateATSScore,
    failureMessage: 'Failed to calculate ATS score',
}));

/** POST /api/analyze/skills — skill gaps between resume and job description. */
router.post('/skills', createAnalysisHandler({
    type: TYPES.skillGap,
    field: 'cachedSkillGapData',
    generate: analyzeSkillGap,
    failureMessage: 'Failed to analyze skill gaps',
}));

/** POST /api/analyze/interview-prep — interview questions based on resume and JD. */
router.post('/interview-prep', createAnalysisHandler({
    type: TYPES.interview,
    field: 'cachedInterviewData',
    generate: generateInterviewQuestions,
    failureMessage: 'Failed to generate interview questions',
}));

/**
 * Collect the matched and missing skills from the saved analyses, if there are any.
 */
async function getKnownSkills(sessionId) {
    const saved = await Session.findOne({ sessionId })
        .select('cachedAtsData.details cachedSkillGapData')
        .lean();
    const keywords = saved?.cachedAtsData?.details;
    const skillGap = saved?.cachedSkillGapData;

    return {
        matched: [...new Set([...(skillGap?.matched || []), ...(keywords?.matchedKeywords || [])])],
        missing: [...new Set([
            ...(skillGap?.missing || []).map(item => item.skill),
            ...(keywords?.missingKeywords || []),
        ])],
    };
}

/**
 * POST /api/analyze/suggestions
 * Generate resume bullet improvement suggestions via LLM.
 */
router.post('/suggestions', async (req, res) => {
    try {
        const { sessionId } = req.body;
        if (!sessionId) {
            return res.status(400).json({ error: 'Session ID is required' });
        }

        const texts = await getSessionTexts(sessionId, req.user.id);
        if (!texts) {
            return res.status(404).json({ error: 'Session not found or access denied' });
        }

        const { resumeText, jdText, docIds } = texts;
        if (!resumeText || !jdText) {
            return res.status(400).json({
                error: 'Both resume and job description must be uploaded first'
            });
        }

        const { matched, missing } = await getKnownSkills(sessionId);
        const { suggestions, totalCount, failed } = await generateSuggestions(resumeText, jdText, matched, missing);
        if (failed) {
            return res.status(502).json({ error: 'Could not generate suggestions right now. Please try again.' });
        }

        await saveResults(sessionId, docIds, { suggestions });
        res.json({ suggestions, totalCount });

    } catch (error) {
        logger.error({ err: error }, 'Suggestion generation error');
        res.status(500).json({ error: 'Failed to generate suggestions' });
    }
});

/**
 * PATCH /api/analyze/suggestions/:sessionId/:suggestionId
 * Mark a suggestion as accepted (the user copied it).
 */
router.patch('/suggestions/:sessionId/:suggestionId', async (req, res) => {
    try {
        const { sessionId, suggestionId } = req.params;

        const { matchedCount } = await Session.updateOne(
            { sessionId, userId: req.user.id, 'suggestions.id': suggestionId },
            { $set: { 'suggestions.$.accepted': true } }
        );
        if (!matchedCount) {
            return res.status(404).json({ error: 'Suggestion not found' });
        }

        res.json({ success: true, accepted: true });

    } catch (error) {
        logger.error({ err: error }, 'Suggestion update error');
        res.status(500).json({ error: 'Failed to update suggestion' });
    }
});

module.exports = router;

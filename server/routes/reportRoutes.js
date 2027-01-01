const express = require('express');
const router = express.Router();
const authMiddleware = require('../middleware/authMiddleware');
const { generateReport } = require('../services/reportService');
const { getOwnedSession } = require('../services/sessionService');
const { logger } = require('../utils/logger');

router.use(authMiddleware);

/**
 * POST /api/report/generate
 * Generate a PDF analysis report.
 * Body: { sessionId, atsScore?, skillGap?, interviewPrep? }
 * Response: PDF binary stream
 */
router.post('/generate', async (req, res) => {
    try {
        const { sessionId } = req.body;
        if (!sessionId) {
            return res.status(400).json({ error: 'Session ID is required' });
        }

        const session = await getOwnedSession(sessionId, req.user.id);
        if (!session) {
            return res.status(404).json({ error: 'Session not found or access denied' });
        }

        const body = req.body;
        const filenameOf = type => session.files.find(file => file.type === type)?.filename;

        // Prefer server-side saved results; fall back to the request payload,
        // which is all there is when the AI was unavailable (never saved).
        const doc = generateReport({
            atsScore: session.cachedAtsData || body.atsScore,
            skillGap: session.cachedSkillGapData || body.skillGap,
            interviewPrep: session.cachedInterviewData || body.interviewPrep,
            conversationHistory: session.conversationHistory,
            resumeFilename: filenameOf('resume') || 'Resume',
            jdFilename: filenameOf('jd') || 'Job Description'
        });

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', 'attachment; filename="analysis-report.pdf"');
        doc.pipe(res);
    } catch (error) {
        logger.error({ err: error }, 'Report generation error');
        res.status(500).json({ error: 'Failed to generate report' });
    }
});

module.exports = router;

const express = require('express');
const router = express.Router();
const authMiddleware = require('../middleware/authMiddleware');
const { generateReport } = require('../services/reportService');
const Session = require('../models/Session');

router.use(authMiddleware);

/**
 * POST /api/report/generate
 * Generate a PDF analysis report.
 * Body: { sessionId, atsScore?, skillGap?, conversationHistory?, interviewPrep?,
 *         resumeFilename?, jdFilename? }
 * Response: PDF binary stream
 *
 * Data is verified against the session owner; any analysis payload omitted by
 * the client is filled from the server-side cache instead of being trusted.
 */
router.post('/generate', async (req, res) => {
    try {
        const { sessionId } = req.body;
        if (!sessionId) {
            return res.status(400).json({ error: 'Session ID is required' });
        }

        const session = await Session.findOne({ sessionId });
        if (!session || session.userId.toString() !== req.user.id.toString()) {
            return res.status(404).json({ error: 'Session not found or access denied' });
        }

        let {
            atsScore,
            skillGap,
            conversationHistory,
            interviewPrep,
            resumeFilename,
            jdFilename,
        } = req.body;

        // Prefer server-side cached results; fall back to the request payload.
        atsScore = session.cachedAtsData || atsScore;
        skillGap = session.cachedSkillGapData || skillGap;
        interviewPrep = session.cachedInterviewData || interviewPrep;
        if (!Array.isArray(conversationHistory) || conversationHistory.length === 0) {
            conversationHistory = (session.conversationHistory || []).map(message => ({
                role: message.role,
                content: message.content,
            }));
        }

        const resumeFile = session.files?.find(file => file.type === 'resume');
        const jdFile = session.files?.find(file => file.type === 'jd');

        const doc = generateReport({
            atsScore,
            skillGap,
            conversationHistory: conversationHistory || [],
            interviewPrep: interviewPrep || null,
            resumeFilename: resumeFilename || resumeFile?.filename || 'Resume',
            jdFilename: jdFilename || jdFile?.filename || 'Job Description'
        });

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', 'attachment; filename="analysis-report.pdf"');
        doc.pipe(res);
    } catch (error) {
        console.error('Report generation error:', error);
        if (!res.headersSent) {
            res.status(500).json({ error: 'Failed to generate report' });
        }
    }
});

module.exports = router;

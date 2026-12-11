const { generateCoverLetterStream, generateCoverLetterPDF } = require('../services/coverLetterService');
const Session = require('../models/Session');

/**
 * Cover Letter Controller
 * Handles SSE streaming generation and PDF download.
 */

/**
 * POST /api/cover-letter/generate
 * Stream cover letter generation via SSE.
 */
exports.generateHandler = async (req, res) => {
    try {
        const { sessionId, resumeText, jobDescription, companyName, jobTitle, tone, personalNotes } = req.body;
        const userId = req.user.id;

        if (!sessionId || !resumeText || !jobDescription) {
            return res.status(400).json({ error: 'Session ID, resume text, and job description are required' });
        }

        const validTones = ['formal', 'confident', 'concise'];
        const selectedTone = validTones.includes(tone) ? tone : 'formal';

        // Verify session ownership
        const session = await Session.findOne({ sessionId });
        if (!session || session.userId.toString() !== userId.toString()) {
            return res.status(404).json({ error: 'Session not found or access denied' });
        }

        // Set SSE headers
        res.setHeader('Content-Type', 'text/event-stream');
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Connection', 'keep-alive');
        res.setHeader('X-Accel-Buffering', 'no');
        if (typeof res.flushHeaders === 'function') res.flushHeaders();

        let fullText = '';
        let sseBuffer = '';
        let closed = false;

        const send = (payload) => {
            if (closed || res.writableEnded) return;
            res.write(`data: ${JSON.stringify(payload)}\n\n`);
        };

        /**
         * Parse one complete SSE line. A network chunk can end in the middle
         * of a JSON line, so callers must only pass whole lines.
         */
        const processLine = (line) => {
            if (!line.startsWith('data: ')) return;
            const data = line.slice(6).trim();
            if (!data || data === '[DONE]') return;

            try {
                const parsed = JSON.parse(data);
                const content = parsed.choices?.[0]?.delta?.content;
                if (content) {
                    fullText += content;
                    send({ content });
                }
            } catch {
                // Ignore keep-alives / provider-specific events
            }
        };

        const streamResponse = await generateCoverLetterStream(
            resumeText, jobDescription, companyName, jobTitle, selectedTone, personalNotes
        );

        streamResponse.data.on('data', (chunk) => {
            sseBuffer += chunk.toString();
            const lines = sseBuffer.split('\n');
            // Keep the final (possibly partial) line for the next chunk.
            sseBuffer = lines.pop() || '';
            lines.forEach(processLine);
        });

        streamResponse.data.on('end', async () => {
            if (sseBuffer.trim()) processLine(sseBuffer.trim());

            // Persist to session
            try {
                await Session.updateOne(
                    { sessionId },
                    { $set: { coverLetter: fullText, lastActiveAt: new Date() } }
                );
            } catch (err) {
                console.error('[CoverLetter] MongoDB save error:', err);
            }

            if (!res.writableEnded) {
                res.write('data: [DONE]\n\n');
                res.end();
            }
            closed = true;
        });

        streamResponse.data.on('error', (err) => {
            console.error('Stream error:', err);
            send({ error: 'Stream interrupted' });
            closed = true;
            if (!res.writableEnded) res.end();
        });

        // Handle client disconnect
        req.on('close', () => {
            closed = true;
            streamResponse.data.destroy();
        });

    } catch (error) {
        console.error('Cover letter generation error:', error);
        // If headers haven't been sent, return JSON error
        if (!res.headersSent) {
            res.status(500).json({ error: 'Failed to generate cover letter' });
        } else {
            if (!res.writableEnded) {
                res.write(`data: ${JSON.stringify({ error: 'Generation failed' })}\n\n`);
                res.end();
            }
        }
    }
};

/**
 * POST /api/cover-letter/download-pdf
 * Generate and download cover letter as PDF.
 */
exports.downloadPDFHandler = async (req, res) => {
    try {
        const { text, companyName, jobTitle, tone } = req.body;

        if (!text) {
            return res.status(400).json({ error: 'Cover letter text is required' });
        }

        const doc = generateCoverLetterPDF(text, { companyName, jobTitle, tone });

        const safeCompany = String(companyName || 'draft')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '') || 'draft';

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="cover-letter-${safeCompany}.pdf"`);

        doc.pipe(res);

    } catch (error) {
        console.error('Cover letter PDF error:', error);
        res.status(500).json({ error: 'Failed to generate PDF' });
    }
};

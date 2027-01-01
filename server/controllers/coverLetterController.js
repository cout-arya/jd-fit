const { generateCoverLetterStream, generateCoverLetterPDF } = require('../services/coverLetterService');
const { getSessionTexts, saveResults } = require('../services/sessionService');
const { logger } = require('../utils/logger');

/**
 * Cover Letter Controller
 * Handles SSE streaming generation and PDF download.
 */

const VALID_TONES = ['formal', 'confident', 'concise'];

/**
 * Yield text fragments from an OpenRouter SSE stream.
 */
async function* readContent(stream) {
    // Decode as UTF-8 across chunk boundaries; decoding each chunk on its own
    // would garble characters such as ’ that are split between two chunks.
    stream.setEncoding('utf8');

    let buffer = '';
    for await (const chunk of stream) {
        buffer += chunk;
        const lines = buffer.split('\n');
        // Keep the final (possibly partial) line for the next chunk.
        buffer = lines.pop();
        for (const line of lines) yield* parseLine(line);
    }
    yield* parseLine(buffer);
}

function* parseLine(line) {
    if (!line.startsWith('data: ')) return; // keep-alive comments, blank lines
    const data = line.slice(6).trim();
    if (!data || data === '[DONE]') return;

    let event;
    try {
        event = JSON.parse(data);
    } catch {
        return; // provider-specific, non-JSON events
    }
    if (event.error) throw new Error(event.error.message || 'The AI provider reported an error');
    const content = event.choices?.[0]?.delta?.content;
    if (content) yield content;
}

/**
 * POST /api/cover-letter/generate
 * Stream cover letter generation via SSE.
 * Body: { sessionId, companyName?, jobTitle?, tone?, personalNotes? }
 */
exports.generateHandler = async (req, res) => {
    const { sessionId, companyName, jobTitle, tone, personalNotes } = req.body;

    // If the client disconnects we keep generating and save the letter, so it is
    // there when they come back. Only the writes have to stop.
    const send = (payload) => {
        if (!res.writableEnded && !res.destroyed) res.write(`data: ${payload}\n\n`);
    };

    try {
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
                error: 'Both resume and job description must be uploaded before generating a cover letter'
            });
        }

        res.setHeader('Content-Type', 'text/event-stream');
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Connection', 'keep-alive');
        res.setHeader('X-Accel-Buffering', 'no');
        res.flushHeaders();

        const stream = await generateCoverLetterStream(
            resumeText,
            jdText,
            companyName,
            jobTitle,
            VALID_TONES.includes(tone) ? tone : 'formal',
            personalNotes
        );

        let coverLetter = '';
        for await (const content of readContent(stream)) {
            coverLetter += content;
            send(JSON.stringify({ content }));
        }
        if (!coverLetter) throw new Error('The AI returned an empty cover letter');

        await saveResults(sessionId, docIds, { coverLetter });
        send('[DONE]');
        res.end();

    } catch (error) {
        logger.error({ err: error }, 'Cover letter generation error');
        if (!res.headersSent) {
            return res.status(500).json({ error: 'Failed to generate cover letter' });
        }
        send(JSON.stringify({ error: 'Failed to generate cover letter. Please try again.' }));
        res.end();
    }
};

/**
 * POST /api/cover-letter/download-pdf
 * Generate and download cover letter as PDF.
 */
exports.downloadPDFHandler = async (req, res) => {
    try {
        const { text, companyName, jobTitle } = req.body;

        if (typeof text !== 'string' || !text.trim()) {
            return res.status(400).json({ error: 'Cover letter text is required' });
        }

        const doc = generateCoverLetterPDF(text, { companyName, jobTitle });

        const safeCompany = String(companyName || 'draft')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '') || 'draft';

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="cover-letter-${safeCompany}.pdf"`);
        doc.pipe(res);

    } catch (error) {
        logger.error({ err: error }, 'Cover letter PDF error');
        res.status(500).json({ error: 'Failed to generate PDF' });
    }
};

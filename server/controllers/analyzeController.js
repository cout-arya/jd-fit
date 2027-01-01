const { randomUUID } = require('crypto');
const Session = require('../models/Session');
const { getOwnedSession, saveResults } = require('../services/sessionService');
const { extractText } = require('../utils/textExtractor');
const vectorStore = require('../utils/vectorStore');
const { setSessionCache, invalidateSessionCache } = require('../utils/sessionCache');
const { invalidateAnalysisCache } = require('../utils/analysisCache');
const { LIMITS, clampText } = require('../utils/llmInput');
const { chatCompletion } = require('../utils/llmClient');
const { logger } = require('../utils/logger');

const DOCUMENT_TYPES = ['resume', 'jd'];
const MAX_HISTORY_MESSAGES = 20; // 10 turns
const SESSIONS_PER_PAGE = 20;

// ─── Upload Handler ──────────────────────────────────────────────────────────

/**
 * Add a document to a session, replacing any previous file of the same type.
 * A new session is created when no session ID is sent or it no longer exists.
 */
exports.uploadHandler = async (req, res) => {
    try {
        const { sessionId, type } = req.body;
        const userId = req.user.id;
        const file = req.file;

        // Validate the request before doing any expensive work.
        if (!file) {
            return res.status(400).json({ error: 'No file uploaded' });
        }
        if (!DOCUMENT_TYPES.includes(type)) {
            return res.status(400).json({ error: "Document type must be 'resume' or 'jd'" });
        }

        let session = null;
        if (typeof sessionId === 'string' && sessionId) {
            session = await Session.findOne({ sessionId });
            if (session && session.userId.toString() !== userId.toString()) {
                return res.status(403).json({ error: 'Access denied — this session belongs to another user' });
            }
        }

        const text = await extractText(file.buffer, file.mimetype);

        const docId = randomUUID();
        const fileInfo = {
            docId,
            // Browsers send UTF-8 names, which multer decodes as latin1.
            filename: Buffer.from(file.originalname, 'latin1').toString('utf8'),
            type,
            text,
            fileSize: file.size,
            uploadedAt: new Date()
        };

        if (session) {
            const replacedDocIds = session.files.filter(f => f.type === type).map(f => f.docId);

            session.files = [...session.files.filter(f => f.type !== type), fileInfo];

            // All derived data is now stale.
            session.cachedAtsData = null;
            session.cachedSkillGapData = null;
            session.cachedInterviewData = null;
            session.suggestions = [];
            session.coverLetter = null;
            session.conversationHistory = [];
            session.lastActiveAt = new Date();
            await session.save();

            await Promise.all([
                invalidateSessionCache(session.sessionId),
                invalidateAnalysisCache(session.sessionId),
                vectorStore.removeDocuments(replacedDocIds),
            ]);
        } else {
            session = await Session.create({
                sessionId: randomUUID(),
                userId,
                files: [fileInfo],
            });
            await setSessionCache(session.sessionId, session);
        }

        res.json({
            success: true,
            sessionId: session.sessionId,
            document: {
                docId,
                filename: fileInfo.filename,
                type,
                uploadedAt: fileInfo.uploadedAt
            }
        });

    } catch (error) {
        // textExtractor marks unusable files with status 400
        if (error.status === 400) {
            return res.status(400).json({ error: error.message });
        }
        logger.error({ err: error }, 'Upload error');
        res.status(500).json({ error: 'Failed to process file' });
    }
};

// ─── Chat Handler ────────────────────────────────────────────────────────────

exports.chatHandler = async (req, res) => {
    try {
        const { sessionId } = req.body;
        const question = clampText(req.body.question, LIMITS.question).trim();

        if (!sessionId) {
            return res.status(400).json({ error: 'Session ID is required' });
        }
        if (!question) {
            return res.status(400).json({ error: 'Question is required' });
        }

        const session = await getOwnedSession(sessionId, req.user.id);
        if (!session) {
            return res.status(404).json({ error: 'Session not found or access denied' });
        }
        if (session.files.length === 0) {
            return res.status(400).json({ error: 'No documents uploaded in this session' });
        }

        // 1. Retrieve context from vector store
        const citations = await vectorStore.search(question, session.files, 5);
        const contextText = citations
            .map(chunk => `[${chunk.docType.toUpperCase()}] ${chunk.text}`)
            .join('\n\n');

        // 2. Ask the LLM, threading the conversation so far
        const history = session.conversationHistory.map(({ role, content }) => ({ role, content }));
        const answer = await chatCompletion({
            messages: [
                {
                    role: 'system',
                    content: `You are an expert career advisor analyzing a resume and job description.
Answer the user's question based ONLY on the provided context.

Context:
${contextText}

Instructions:
- Provide a helpful, constructive answer.
- Cite specific details from the context.
- If information is missing, state that clearly.`
                },
                ...history.map(({ role, content }) => ({ role, content: clampText(content, LIMITS.historyMessage) })),
                { role: 'user', content: question }
            ]
        });

        const conversationHistory = [
            ...history,
            { role: 'user', content: question },
            { role: 'assistant', content: answer }
        ].slice(-MAX_HISTORY_MESSAGES);

        // 3. Persist the thread. The user still gets the answer if this fails.
        try {
            await saveResults(sessionId, session.files.map(f => f.docId), { conversationHistory });
        } catch (err) {
            logger.error({ err }, '[Chat] MongoDB history write error');
        }

        res.json({
            answer,
            topRelevanceScore: Math.round((citations[0]?.score || 0) * 100) / 100,
            citations
        });

    } catch (error) {
        logger.error({ err: error }, 'Chat error');
        res.status(500).json({ error: 'Failed to generate answer. Please try again.' });
    }
};

/**
 * Clear the persisted conversation history for a session.
 */
exports.clearChat = async (req, res) => {
    try {
        const session = await getOwnedSession(req.params.sessionId, req.user.id);
        if (!session) {
            return res.status(404).json({ error: 'Session not found or access denied' });
        }

        await Session.updateOne(
            { _id: session._id },
            { $set: { conversationHistory: [], lastActiveAt: new Date() } }
        );

        res.json({ success: true, message: 'Conversation cleared' });
    } catch (error) {
        logger.error({ err: error }, 'Clear chat error');
        res.status(500).json({ error: 'Failed to clear conversation' });
    }
};

// ─── Session Management ─────────────────────────────────────────────────────

/**
 * List a page of the user's sessions, most recently used first.
 * Query: before? - `lastActiveAt` of the last session on the previous page
 * The `X-Has-More` header tells whether there are older ones.
 */
exports.listSessions = async (req, res) => {
    try {
        const { before } = req.query;
        const filter = { userId: req.user.id };
        if (before !== undefined) {
            filter.lastActiveAt = { $lt: new Date(before) };
            if (Number.isNaN(filter.lastActiveAt.$lt.getTime())) {
                return res.status(400).json({ error: "'before' must be a date" });
            }
        }

        // One more than needed shows whether another page follows.
        const sessions = await Session.find(filter)
            .sort({ lastActiveAt: -1 })
            .limit(SESSIONS_PER_PAGE + 1)
            .select('sessionId files.filename files.type createdAt lastActiveAt')
            .lean();

        res.setHeader('X-Has-More', String(sessions.length > SESSIONS_PER_PAGE));
        res.json(sessions.slice(0, SESSIONS_PER_PAGE));
    } catch (error) {
        logger.error({ err: error }, 'List sessions error');
        res.status(500).json({ error: 'Failed to list sessions' });
    }
};

/**
 * Delete a session, its search index and its cached data.
 */
exports.deleteSession = async (req, res) => {
    try {
        const { sessionId } = req.params;
        const session = await getOwnedSession(sessionId, req.user.id);
        if (!session) {
            return res.status(404).json({ error: 'Session not found or access denied' });
        }

        await Session.deleteOne({ _id: session._id });

        await Promise.all([
            vectorStore.removeDocuments(session.files.map(f => f.docId)),
            invalidateSessionCache(sessionId),
            invalidateAnalysisCache(sessionId),
        ]);

        res.json({ success: true, message: 'Session deleted' });
    } catch (error) {
        logger.error({ err: error }, 'Delete session error');
        res.status(500).json({ error: 'Failed to delete session' });
    }
};

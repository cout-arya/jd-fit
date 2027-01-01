/**
 * End-to-end tests through the real app with Redis and OpenRouter replaced by
 * in-memory fakes.
 */
const { PassThrough } = require('stream');

const mockRedis = new Map();
jest.mock('../utils/redisClient', () => ({
    getClient: () => null,
    isRedisAvailable: () => false, // rate limits use memory
    getRedisStatus: () => ({ configured: false, error: null }),
    safeGet: async key => mockRedis.get(key) ?? null,
    safeSet: async (key, value) => { mockRedis.set(key, value); return true; },
    safeDel: async (...keys) => { keys.forEach(key => mockRedis.delete(key)); return true; },
    safeExists: async key => mockRedis.has(key),
}));
jest.mock('axios');

const request = require('supertest');
const axios = require('axios');
const jwt = require('jsonwebtoken');
const { setupTestDB, teardownTestDB, clearTestDB, createTestUser } = require('./setup');

const RESUME = 'Experience: built React apps for five years';
const JD = 'Looking for a senior React engineer with AWS';

let app, user, token, otherToken, llm, Session, DocumentIndex, breaker;

/** Route fake OpenRouter calls: embeddings always work, chat uses `llm`. */
function mockOpenRouter() {
    axios.post.mockImplementation(async (url, body) => {
        if (url.endsWith('/embeddings')) {
            return { data: { data: body.input.map(() => ({ embedding: [1, 0.5] })) } };
        }
        return llm(body);
    });
}

const reply = content => ({
    data: { choices: [{ message: { content: typeof content === 'string' ? content : JSON.stringify(content) } }] },
});

const as = (bearer, req) => req.set('Authorization', `Bearer ${bearer}`);
const post = (url, body, bearer = token) => as(bearer, request(app).post(url)).send(body);
const upload = (type, text, sessionId, bearer = token) => {
    const req = as(bearer, request(app).post('/api/upload')).field('type', type);
    if (sessionId) req.field('sessionId', sessionId);
    return req.attach('file', Buffer.from(text), { filename: `${type}.txt`, contentType: 'text/plain' });
};
async function createSession() {
    const { body } = await upload('resume', RESUME);
    await upload('jd', JD, body.sessionId);
    return body.sessionId;
}

beforeAll(async () => {
    await setupTestDB();
    app = require('../server');
    Session = require('../models/Session');
    DocumentIndex = require('../models/DocumentIndex');
    ({ breaker } = require('../utils/llmClient'));
});

afterAll(teardownTestDB);

beforeEach(async () => {
    mockRedis.clear();
    breaker.reset();
    axios.post.mockClear();
    mockOpenRouter();
    llm = async () => { throw new Error('LLM is down'); };
    ({ user, token } = await createTestUser());
    otherToken = jwt.sign({ id: '507f1f77bcf86cd799439011', username: 'other' }, process.env.JWT_SECRET);
});

afterEach(clearTestDB);

describe('session ownership', () => {
    it.each(['score', 'skills', 'interview-prep'])(
        'should not serve cached /%s results to another user', async (endpoint) => {
            const sessionId = await createSession();
            const type = { score: 'ats', skills: 'skillGap', 'interview-prep': 'interview' }[endpoint];
            mockRedis.set(`analysis:${sessionId}:${type}`, JSON.stringify({ secret: true }));

            const own = await post(`/api/analyze/${endpoint}`, { sessionId });
            expect(own.body).toEqual({ secret: true });

            const other = await post(`/api/analyze/${endpoint}`, { sessionId }, otherToken);
            expect(other.status).toBe(404);
        });

    it('should not accept an object as session ID', async () => {
        await createSession();
        const res = await post('/api/analyze/score', { sessionId: { $ne: null } });
        expect(res.status).toBe(404);
    });

    it('should reject uploads into another user\'s session', async () => {
        const sessionId = await createSession();
        const res = await upload('resume', RESUME, sessionId, otherToken);
        expect(res.status).toBe(403);
    });
});

describe('analysis caching', () => {
    const questions = [{ question: 'Why React?', type: 'Technical', difficulty: 'Easy', suggestedAnswer: 'Because.' }];

    it('should save a good result and reuse it', async () => {
        const sessionId = await createSession();
        llm = async () => reply(questions);
        await post('/api/analyze/interview-prep', { sessionId });

        mockRedis.clear();
        llm = async () => { throw new Error('should not be called'); };
        const res = await post('/api/analyze/interview-prep', { sessionId });
        expect(res.body.questions).toEqual(questions);
    });

    it('should not save fallback results from an AI outage', async () => {
        const sessionId = await createSession();
        const fallback = await post('/api/analyze/interview-prep', { sessionId });
        expect(fallback.status).toBe(200);
        expect(fallback.body.degraded).toBe(true);

        llm = async () => reply(questions);
        const res = await post('/api/analyze/interview-prep', { sessionId });
        expect(res.body.questions).toEqual(questions);
    });

    it('should not save results for a document that was replaced meanwhile', async () => {
        const sessionId = await createSession();
        llm = async () => {
            await upload('resume', 'A completely different resume text', sessionId);
            return reply(questions);
        };
        await post('/api/analyze/interview-prep', { sessionId });

        const session = await Session.findOne({ sessionId });
        expect(session.cachedInterviewData).toBeNull();
        expect(mockRedis.has(`analysis:${sessionId}:interview`)).toBe(false);
    });

    it('should base suggestions on the saved analyses', async () => {
        const sessionId = await createSession();
        await Session.updateOne({ sessionId }, {
            cachedSkillGapData: { matched: ['React'], partial: [], missing: [{ skill: 'Terraform', suggestion: 'x' }] },
            cachedAtsData: { details: { matchedKeywords: ['React'], missingKeywords: ['Kafka'] } },
        });
        let prompt;
        llm = async (body) => {
            prompt = body.messages.at(-1).content;
            return reply({ suggestions: [] });
        };
        const res = await post('/api/analyze/suggestions', { sessionId });
        expect(res.body.totalCount).toBe(0);
        expect(prompt).toContain('(do not focus on these): React\n');
        expect(prompt).toContain('(never claim these in a rewrite): Terraform, Kafka\n');
    });

    it('should report an AI outage instead of "no suggestions"', async () => {
        const sessionId = await createSession();
        const res = await post('/api/analyze/suggestions', { sessionId });
        expect(res.status).toBe(502);
    });

    it('should keep a suggestion accepted when it is copied twice', async () => {
        const sessionId = await createSession();
        await Session.updateOne({ sessionId }, { suggestions: [{ id: 's1', originalBullet: 'x' }] });
        const url = `/api/analyze/suggestions/${sessionId}/s1`;
        await as(token, request(app).patch(url));
        const res = await as(token, request(app).patch(url));
        expect(res.body.accepted).toBe(true);
        expect((await as(otherToken, request(app).patch(url))).status).toBe(404);
    });
});

describe('chat', () => {
    it('should answer without sending embeddings to the client', async () => {
        const sessionId = await createSession();
        llm = async () => reply('You fit well.');
        const res = await post('/api/chat', { sessionId, question: 'Do I fit?' });

        expect(res.body.answer).toBe('You fit well.');
        expect(res.body.citations).toHaveLength(2);
        expect(res.body.citations[0]).not.toHaveProperty('embedding');
    });

    it('should remember earlier turns', async () => {
        const sessionId = await createSession();
        llm = async () => reply('First answer');
        await post('/api/chat', { sessionId, question: 'First question' });

        let messages;
        llm = async (body) => { messages = body.messages; return reply('Second answer'); };
        await post('/api/chat', { sessionId, question: 'Second question' });
        expect(messages.slice(1)).toEqual([
            { role: 'user', content: 'First question' },
            { role: 'assistant', content: 'First answer' },
            { role: 'user', content: 'Second question' },
        ]);

        const saved = await as(token, request(app).get(`/api/analyze/cached/${sessionId}`));
        expect(saved.body.conversationHistory.map(m => m.content))
            .toEqual(['First question', 'First answer', 'Second question', 'Second answer']);
    });

    it('should not restore a conversation about a replaced document', async () => {
        const sessionId = await createSession();
        llm = async () => {
            await upload('resume', 'A completely different resume text', sessionId);
            return reply('About the old resume');
        };
        await post('/api/chat', { sessionId, question: 'Do I fit?' });
        expect((await Session.findOne({ sessionId })).conversationHistory).toHaveLength(0);
    });

    it('should index documents once and rebuild an index that was removed', async () => {
        const sessionId = await createSession();
        llm = async () => reply('Works.');
        const embeddedTexts = () => axios.post.mock.calls
            .filter(([url]) => url.endsWith('/embeddings'))
            .flatMap(([, body]) => body.input);
        const ask = async () => {
            axios.post.mockClear();
            const res = await post('/api/chat', { sessionId, question: 'Do I fit?' });
            expect(res.body.citations.map(c => c.text).sort()).toEqual([RESUME, JD].sort());
            return embeddedTexts().sort();
        };

        expect(await ask()).toEqual(['Do I fit?', RESUME, JD].sort());
        expect(await ask()).toEqual(['Do I fit?']);
        await DocumentIndex.deleteMany({}); // MongoDB does this after 30 days without use
        expect(await ask()).toEqual(['Do I fit?', RESUME, JD].sort());
    });

    it('should rank chunks by similarity to the question', async () => {
        const sessionId = await createSession();
        const vectors = { [RESUME]: [0.1, 0.9], [JD]: [0.9, 0.1], 'About the job': [1, 0] };
        axios.post.mockImplementation(async (url, body) => url.endsWith('/embeddings')
            ? { data: { data: body.input.map(text => ({ embedding: vectors[text] })) } }
            : reply('ok'));

        const { body } = await post('/api/chat', { sessionId, question: 'About the job' });
        expect(body.citations.map(c => c.docType)).toEqual(['jd', 'resume']);
        expect(body.topRelevanceScore).toBe(0.99);
    });

    it('should remove the index of replaced and deleted documents', async () => {
        const sessionId = await createSession();
        llm = async () => reply('ok');
        await post('/api/chat', { sessionId, question: 'Do I fit?' });
        expect(await DocumentIndex.countDocuments()).toBe(2);

        await upload('resume', 'A completely different resume text', sessionId);
        expect(await DocumentIndex.find().distinct('type')).toEqual(['jd']);

        await as(token, request(app).delete(`/api/sessions/${sessionId}`));
        expect(await DocumentIndex.countDocuments()).toBe(0);
    });
});

describe('cover letter', () => {
    /** Stream an SSE body split at awkward places: mid-JSON and mid-character. */
    function streamReply(events) {
        const bytes = Buffer.from(events.map(e => `data: ${JSON.stringify(e)}\n\n`).join('') + 'data: [DONE]\n\n');
        const stream = new PassThrough();
        for (const byte of bytes) stream.write(Buffer.from([byte]));
        stream.end();
        return { data: stream };
    }
    const delta = content => ({ choices: [{ delta: { content } }] });

    it('should stream, save and restore the letter', async () => {
        const sessionId = await createSession();
        llm = async () => streamReply([delta('I’m a '), delta('great fit — José')]);

        const res = await post('/api/cover-letter/generate', { sessionId, tone: 'formal', resumeText: RESUME, jobDescription: JD });
        const text = res.text.split('\n\n')
            .filter(line => line.startsWith('data: {'))
            .map(line => JSON.parse(line.slice(6)).content)
            .join('');
        expect(text).toBe('I’m a great fit — José');

        // Any cached analysis used to hide the saved letter from this endpoint.
        mockRedis.set(`analysis:${sessionId}:ats`, JSON.stringify({ score: 1 }));
        const cached = await as(token, request(app).get(`/api/analyze/cached/${sessionId}`));
        expect(cached.body.coverLetter).toBe('I’m a great fit — José');
    });

    it('should report a provider error and keep the previous letter', async () => {
        const sessionId = await createSession();
        await Session.updateOne({ sessionId }, { coverLetter: 'previous letter' });
        llm = async () => streamReply([{ error: { message: 'overloaded' } }]);

        const res = await post('/api/cover-letter/generate', { sessionId, resumeText: RESUME, jobDescription: JD });
        expect(res.text).toContain('"error"');
        expect((await Session.findOne({ sessionId })).coverLetter).toBe('previous letter');
    });
});

describe('session history', () => {
    const list = query => as(token, request(app).get('/api/sessions')).query(query);
    const names = res => res.body.map(session => session.sessionId);

    beforeEach(() => Session.insertMany(Array.from({ length: 45 }, (_, i) => ({
        sessionId: `s${i}`, userId: user._id, lastActiveAt: new Date(2026, 0, 1, 0, i), files: [{ text: 'secret' }],
    }))));

    it('should page through every session, newest first', async () => {
        const pages = [await list()];
        while (pages.at(-1).headers['x-has-more'] === 'true') {
            pages.push(await list({ before: pages.at(-1).body.at(-1).lastActiveAt }));
        }
        expect(pages.map(page => page.body.length)).toEqual([20, 20, 5]);
        expect(pages.flatMap(names)).toEqual(Array.from({ length: 45 }, (_, i) => `s${44 - i}`));
        expect(JSON.stringify(pages[0].body)).not.toContain('secret');
    });

    it('should move an opened session to the top', async () => {
        await as(token, request(app).get('/api/analyze/cached/s3'));
        expect(names(await list())[0]).toBe('s3');
    });

    it('should reject an invalid date', async () => {
        expect((await list({ before: 'yesterday-ish' })).status).toBe(400);
    });
});

describe('AI outages', () => {
    it('should accept uploads while the AI is down', async () => {
        axios.post.mockRejectedValue(new Error('down'));
        expect((await upload('resume', RESUME)).status).toBe(200);
    });

    it('should stop calling the AI after repeated failures', async () => {
        const sessionId = await createSession();
        for (let i = 0; i < 12; i++) await post('/api/analyze/suggestions', { sessionId });
        expect(axios.post.mock.calls.length).toBeLessThan(12);

        const calls = axios.post.mock.calls.length;
        expect((await post('/api/analyze/suggestions', { sessionId })).status).toBe(502);
        expect(axios.post.mock.calls.length).toBe(calls);
    });
});

describe('uploads and reports', () => {
    it('should replace a file of the same type and clear derived data', async () => {
        const sessionId = await createSession();
        await Session.updateOne({ sessionId }, { cachedAtsData: { score: 1 }, coverLetter: 'old' });
        await upload('resume', 'An updated resume with more text', sessionId);

        const session = await Session.findOne({ sessionId });
        expect(session.files.map(f => f.type).sort()).toEqual(['jd', 'resume']);
        expect(session.cachedAtsData).toBeNull();
        expect(session.coverLetter).toBeNull();
    });

    it('should keep accents in file names', async () => {
        const { body } = await as(token, request(app).post('/api/upload'))
            .field('type', 'resume')
            .attach('file', Buffer.from(RESUME), { filename: 'Résumé – José.txt', contentType: 'text/plain' });
        expect(body.document.filename).toBe('Résumé – José.txt');
    });

    it('should explain why a file was rejected', async () => {
        const res = await upload('resume', 'short');
        expect(res.status).toBe(400);
        expect(res.body.error).toMatch(/no readable text/i);
    });

    it('should draw only characters the PDF font supports', async () => {
        const sessionId = await createSession();
        await Session.updateOne({ sessionId }, {
            cachedSkillGapData: {
                matched: ['React'],
                partial: [{ jdSkill: 'AWS', resumeSkill: 'GCP' }],
                missing: [{ skill: 'Go', suggestion: 'Learn it \u2192 ship it \u2705' }],
            },
        });
        const res = await as(token, request(app).post('/api/report/generate'))
            .send({ sessionId })
            .buffer()
            .parse((stream, done) => {
                const chunks = [];
                stream.on('data', chunk => chunks.push(chunk));
                stream.on('end', () => done(null, Buffer.concat(chunks)));
            });

        const { text } = await require('pdf-parse/lib/pdf-parse.js')(new Uint8Array(res.body));
        expect(text).toContain('• React');
        expect(text).toContain('• AWS (you have: GCP)');
        expect(text).toContain('• Go — Learn it -> ship it');
    });
});

describe('app', () => {
    it('should answer 400, not 500, when the body is missing', async () => {
        const res = await request(app).post('/api/auth/login');
        expect(res.status).toBe(400);
    });

    it('should reject unknown origins with JSON', async () => {
        const res = await request(app).get('/health').set('Origin', 'https://evil.example');
        expect(res.status).toBe(403);
        expect(res.body.error).toMatch(/not allowed/i);
    });
});

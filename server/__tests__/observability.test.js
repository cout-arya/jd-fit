const request = require('supertest');
const express = require('express');
const multer = require('multer');
const CircuitBreaker = require('../utils/circuitBreaker');
const { logger, createLogger, requestContext, serializeError } = require('../utils/logger');
const { requestLogger, recordLatency, takeLatencySummary } = require('../middleware/requestLogger');

describe('logger', () => {
    it('should never include the API key of a failed AI call', () => {
        const error = Object.assign(new Error('Request failed with status code 401'), {
            config: { headers: { Authorization: 'Bearer sk-secret' } },
            request: { _header: 'Authorization: Bearer sk-secret' },
            response: { status: 401, config: { headers: { Authorization: 'Bearer sk-secret' } }, data: { error: { message: 'Invalid key' } } },
        });
        const logged = serializeError(error);
        expect(logged).toMatchObject({ status: 401, message: 'Invalid key' });
        expect(JSON.stringify(logged)).not.toContain('sk-secret');
    });

    it('should add the request ID, but nothing from earlier lines', () => {
        const lines = [];
        const log = createLogger({ write: line => lines.push(JSON.parse(line)) });
        log.level = 'info';
        requestContext.run({ requestId: 'r1' }, () => {
            log.error({ err: new Error('boom') }, 'first');
            log.info({ status: 502 }, 'second');
        });
        log.info('outside');

        expect(lines[0]).toMatchObject({ level: 'error', requestId: 'r1', err: { message: 'boom' }, msg: 'first' });
        expect(lines[1]).toEqual({ level: 'info', time: expect.any(String), requestId: 'r1', status: 502, msg: 'second' });
        expect(lines[2].requestId).toBeUndefined();
    });
});

describe('request logger', () => {
    let app, logged, seenIds;

    beforeEach(() => {
        takeLatencySummary();
        logged = [];
        seenIds = [];
        jest.spyOn(logger, 'info').mockImplementation(entry => logged.push(entry));
        jest.spyOn(logger, 'error').mockImplementation(entry => logged.push(entry));

        const remember = (req, res) => {
            seenIds.push(requestContext.getStore()?.requestId);
            res.json({});
        };
        const router = express.Router();
        router.get('/items/:id', remember);
        router.post('/upload', multer().single('file'), remember);
        router.post('/json', express.json(), remember);
        router.get('/broken', (req, res) => res.status(500).end());
        app = express();
        app.use(requestLogger);
        app.use('/api', router);
    });

    afterEach(() => jest.restoreAllMocks());

    it('should log the route pattern, status and duration, but not the URL', async () => {
        const res = await request(app).get('/api/items/private-id?token=abc');
        expect(logged[0]).toMatchObject({ route: 'GET /api/items/:id', status: 200, requestId: res.headers['x-request-id'] });
        expect(logged[0].durationMs).toEqual(expect.any(Number));
        expect(JSON.stringify(logged)).not.toMatch(/private-id|abc/);
    });

    it('should keep the request ID while reading uploads and JSON bodies', async () => {
        const upload = await request(app).post('/api/upload').attach('file', Buffer.alloc(200000), 'cv.pdf');
        const json = await request(app).post('/api/json').send({ text: 'x'.repeat(50000) });
        expect(seenIds).toEqual([upload.headers['x-request-id'], json.headers['x-request-id']]);
    });

    it('should report the p95 latency per route', async () => {
        for (let ms = 1; ms <= 100; ms++) recordLatency('GET /slow', ms * 10);
        await request(app).get('/api/broken');
        await request(app).get('/unknown');

        const summary = takeLatencySummary();
        expect(summary.map(({ route }) => route)).toEqual(['GET /slow', 'GET /api/broken']);
        expect(summary[0]).toEqual({ route: 'GET /slow', count: 100, p50: 500, p95: 950, max: 1000 });
        expect(takeLatencySummary()).toEqual([]);
    });
});

describe('circuit breaker', () => {
    const outage = new Error('timeout');
    const rejected = Object.assign(new Error('bad request'), { rejected: true });
    let breaker, service, now;
    const call = () => breaker.run(service).catch(error => error);

    beforeEach(() => {
        now = 1000;
        jest.spyOn(Date, 'now').mockImplementation(() => now);
        service = jest.fn().mockRejectedValue(outage);
        breaker = new CircuitBreaker({ failureLimit: 3, cooldownMs: 100, isOutage: error => !error.rejected });
    });

    afterEach(() => jest.restoreAllMocks());

    it('should pause after repeated failures and try again after the cooldown', async () => {
        for (let i = 0; i < 5; i++) await call();
        expect(service).toHaveBeenCalledTimes(3);

        now += 100;
        expect(await call()).toBe(outage); // still down: one attempt, then pause again
        await call();
        expect(service).toHaveBeenCalledTimes(4);

        now += 100;
        service.mockResolvedValue('ok');
        expect(await call()).toBe('ok');
        expect(await call()).toBe('ok');
    });

    it('should only count failures in a row, and no rejected requests', async () => {
        for (const result of [outage, outage, rejected, outage, outage]) {
            service.mockRejectedValueOnce(result);
            await call();
        }
        expect(service).toHaveBeenCalledTimes(5);
        expect(await call()).toBe(outage);
    });
});

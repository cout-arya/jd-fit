const request = require('supertest');
const mongoose = require('mongoose');
const { setupTestDB, teardownTestDB, clearTestDB } = require('./setup');

// Must set env before requiring app
let app;

beforeAll(async () => {
    await setupTestDB();
    // Require app after env is set (avoid double-listen)
    const express = require('express');
    const cors = require('cors');
    const authRoutes = require('../routes/auth');

    app = express();
    app.use(cors());
    app.use(express.json());
    app.use('/api/auth', authRoutes);
});

afterAll(async () => {
    await teardownTestDB();
});

afterEach(async () => {
    await clearTestDB();
});

describe('POST /api/auth/register', () => {
    it('should register a new user and return tokens (201-equivalent)', async () => {
        const res = await request(app)
            .post('/api/auth/register')
            .send({ username: 'newuser', email: 'new@test.com', password: 'Pass1234!' });

        expect(res.status).toBe(200);
        expect(res.body).toHaveProperty('accessToken');
        expect(res.body).toHaveProperty('refreshToken');
        expect(res.body.user).toHaveProperty('id');
        expect(res.body.user.username).toBe('newuser');
    });

    it('should reject duplicate email', async () => {
        await request(app)
            .post('/api/auth/register')
            .send({ username: 'user1', email: 'dup@test.com', password: 'Pass1234!' });

        const res = await request(app)
            .post('/api/auth/register')
            .send({ username: 'user2', email: 'dup@test.com', password: 'Pass5678!' });

        expect(res.status).toBe(400);
        expect(res.body.error).toMatch(/already exists/i);
    });

    it('should reject missing fields', async () => {
        const res = await request(app)
            .post('/api/auth/register')
            .send({ email: 'no@pass.com' });

        expect(res.status).toBe(400);
        expect(res.body.error).toMatch(/required/i);
    });
});

describe('POST /api/auth/login', () => {
    beforeEach(async () => {
        await request(app)
            .post('/api/auth/register')
            .send({ username: 'loginuser', email: 'login@test.com', password: 'Pass1234!' });
    });

    it('should login successfully and return tokens', async () => {
        const res = await request(app)
            .post('/api/auth/login')
            .send({ email: 'login@test.com', password: 'Pass1234!' });

        expect(res.status).toBe(200);
        expect(res.body).toHaveProperty('accessToken');
        expect(res.body).toHaveProperty('refreshToken');
        expect(res.body.user.email).toBe('login@test.com');
    });

    it('should reject wrong password', async () => {
        const res = await request(app)
            .post('/api/auth/login')
            .send({ email: 'login@test.com', password: 'WrongPass!' });

        expect(res.status).toBe(400);
        expect(res.body.error).toMatch(/invalid credentials/i);
    });

    it('should reject unknown email', async () => {
        const res = await request(app)
            .post('/api/auth/login')
            .send({ email: 'ghost@test.com', password: 'Pass1234!' });

        expect(res.status).toBe(400);
        expect(res.body.error).toMatch(/invalid credentials/i);
    });
});

describe('POST /api/auth/refresh', () => {
    it('should issue a new access token with valid refresh token', async () => {
        const reg = await request(app)
            .post('/api/auth/register')
            .send({ username: 'refreshuser', email: 'refresh@test.com', password: 'Pass1234!' });

        const res = await request(app)
            .post('/api/auth/refresh')
            .send({ refreshToken: reg.body.refreshToken });

        expect(res.status).toBe(200);
        expect(res.body).toHaveProperty('accessToken');
    });

    it('should reject invalid refresh token', async () => {
        const res = await request(app)
            .post('/api/auth/refresh')
            .send({ refreshToken: 'invalid-token' });

        expect(res.status).toBe(401);
    });
});

describe('refresh token revocation', () => {
    const credentials = { email: 'devices@test.com', password: 'Pass1234!' };
    const login = async () => (await request(app).post('/api/auth/login').send(credentials)).body.refreshToken;
    const refresh = refreshToken => request(app).post('/api/auth/refresh').send({ refreshToken });
    const logout = refreshToken => request(app).post('/api/auth/logout').send({ refreshToken });

    beforeEach(() => request(app).post('/api/auth/register').send({ username: 'devices', ...credentials }));

    it('should reject a logged-out token, also after logging in again', async () => {
        const first = await login();
        await logout(first);
        expect((await refresh(first)).status).toBe(401);

        await login();
        expect((await refresh(first)).status).toBe(401);
    });

    it('should keep other devices signed in', async () => {
        const [laptop, phone] = [await login(), await login()];
        await logout(laptop);
        expect((await refresh(phone)).status).toBe(200);
    });

    it('should reject a non-string token (400)', async () => {
        expect((await refresh({ $ne: null })).status).toBe(400);
    });
});

describe('password hashing', () => {
    const User = require('../models/User');
    const email = 'old@test.com';
    const login = password => request(app).post('/api/auth/login').send({ email, password });
    const storedHash = async () => (await User.findOne({ email })).password;

    /** An account created while passwords were still hashed with bcrypt. */
    async function createOldAccount(password) {
        const hash = await require('bcryptjs').hash(password, 4);
        await User.collection.insertOne({ username: 'old', email, password: hash, refreshTokenHashes: [] });
        return hash;
    }

    it('should store new passwords with Argon2id', async () => {
        await request(app).post('/api/auth/register').send({ username: 'old', email, password: 'Pass1234!' });
        expect(await storedHash()).toMatch(/^\$argon2id\$/);
    });

    it('should upgrade a bcrypt hash at the next correct login', async () => {
        const oldHash = await createOldAccount('Pass1234!');

        expect((await login('WrongPass!')).status).toBe(400);
        expect(await storedHash()).toBe(oldHash);

        expect((await login('Pass1234!')).status).toBe(200);
        expect(await storedHash()).toMatch(/^\$argon2id\$/);

        expect((await login('Pass1234!')).status).toBe(200);
        expect((await login('WrongPass!')).status).toBe(400);
    });

    it('should not upgrade a password that bcrypt only checks in part', async () => {
        const oldHash = await createOldAccount('x'.repeat(80));
        expect((await login('x'.repeat(75))).status).toBe(200);
        expect(await storedHash()).toBe(oldHash);
    });
});

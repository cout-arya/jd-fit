# JDFit — Bug Audit & Fix Report

> A structured record of the issues found while auditing the JDFit codebase, what was changed, why, and how it was verified. Written to be used directly as interview preparation material.

---

## 1. Executive summary

I audited the full stack (React 19 + Vite client, Express 5 + Mongoose 9 server, optional Redis, custom vector store, OpenRouter LLM integration) and fixed issues across five categories:

| Category | Examples | Impact |
|---|---|---|
| **Security & privacy** | Real PII committed to git, permissive CORS, missing auth validation | Prevents data leaks and credential abuse |
| **Data lifecycle** | Duplicate uploads never removed old vectors, chat threads survived deletion, stale caches served wrong results | Correctness + lower storage/LLM cost |
| **Reliability** | SSE stream corruption, unguarded JSON parse crashes, startup race with Redis | Fewer crashes and broken responses |
| **LLM cost control** | Unbounded resume/JD text sent to the model | Prevents oversized prompts and surprise bills |
| **UX correctness** | Regenerate button ignored, cover letter lost on refresh, upload spinner stuck | Features behave as users expect |

**Result:** client lint clean, client production build succeeds, server test suite **6 suites / 47 tests passing** (2 new tests added).

All fixes are committed and pushed. The PII file and other obsolete artifacts were also purged from git history.

---

## 2. Verification

Run from the repository root unless noted.

| Check | Command | Result |
|---|---|---|
| Client lint | `cd client && npm run lint` | Exit 0, no errors |
| Client build | `cd client && npm run build` | Built successfully (688 kB chunk — pre-existing warning) |
| Server tests | `cd server && npm test` | **6 suites / 47 tests passed**, exit 0 |
| Diff review | `git diff --stat` | 29 modified files, 3 new files, 1 tracked data file removed from index |

The only build warning is Vite's `>500 kB` chunk-size advisory, which existed before these changes and is listed in follow-ups.

---

## 3. Change map

| Theme | Files |
|---|---|
| Repo hygiene / PII | `.gitignore`, `server/data/vectors.json` (untracked), `.env.example`, `server/.env.example` |
| Server hardening | `server/server.js`, `server/models/User.js`, `server/routes/auth.js` |
| Uploads & vectors | `server/controllers/analyzeController.js`, `server/utils/vectorStore.js`, `server/utils/textExtractor.js` |
| Chat | `server/controllers/analyzeController.js`, `server/routes/api.js`, `client/src/components/ChatInterface.jsx` |
| Cover letter / SSE | `server/controllers/coverLetterController.js`, `client/src/pages/CoverLetterPage.jsx` |
| LLM input limits | `server/utils/llmInput.js` (new), all `server/services/*Service.js` |
| Reports | `server/routes/reportRoutes.js`, `server/services/reportService.js` |
| Analysis caching | `server/routes/analyzeRoutes.js`, `client/src/context/SessionContext.jsx`, `client/src/pages/InterviewPrepPage.jsx` |
| Client robustness | `client/src/context/AuthContext.jsx`, `client/src/components/Auth/GoogleSignInButton.jsx`, `client/src/components/ATSScoreCard.jsx`, `client/src/components/FileUpload.jsx`, `client/src/components/SuggestionsPanel.jsx` |
| Tests / CI / Docker / docs | `server/__tests__/auth.test.js`, `server/__tests__/chat.test.js`, `.github/workflows/ci.yml`, `server/Dockerfile`, `README.md` |

---

## 4. Detailed fixes

### 4.1 Security & privacy

#### 4.1.1 Real PII was committed to the repository — **critical**

- **Problem:** `server/data/vectors.json` was tracked by git and contained real personal data (name, phone number, email, LinkedIn/GitHub profile, education history) from uploaded documents. It was also 178k lines and changed at runtime, so every run dirtied the working tree.
- **Root cause:** The runtime vector store persisted to a path inside the repo that was not ignored.
- **Fix:**
  - Added `server/data/` to `.gitignore`.
  - Ran `git rm --cached server/data/vectors.json` so the file stays on disk for the running app but is no longer tracked. The deletion is staged.
- **Files:** `.gitignore`, `server/data/vectors.json` (index only).
- **History purge (done):** `server/data/vectors.json` was removed from every commit, so it no longer appears in the repository history. See §6.1.

#### 4.1.2 CORS reflected every origin — **high**

- **Problem:** `corsOptions.origin` was `true`, which reflects any requesting origin while `credentials: true` is enabled.
- **Root cause:** A convenience setting left in from development.
- **Fix:** Replaced with an explicit allowlist from `ALLOWED_ORIGINS` (comma-separated, sensible localhost defaults). Requests without an `Origin` header (curl, health checks) are still allowed; unknown browser origins receive a `403`.
- **Files:** `server/server.js`.

#### 4.1.3 Rate limiter silently always used memory — **medium**

- **Problem:** Rate-limit stores were created once at module load. At that moment `ioredis` was still connecting, so `isRedisAvailable()` returned `false` and every limiter fell back to memory permanently. In a multi-instance deployment each instance would enforce its own limit, making the configured limits ineffective.
- **Root cause:** Availability was evaluated before the Redis connection was established.
- **Fix:** Introduced `HybridRateLimitStore`, a delegating store that:
  - Initializes the in-memory `MemoryStore` immediately (so requests never block).
  - Lazily initializes `RedisStore` only once Redis is actually reachable (it loads Lua scripts through Redis, so early `init` was the source of rejected promises).
  - Re-checks availability on every operation and transparently falls back to memory if Redis disappears mid-request.
  - Sets `localKeys = false` so keys are prefixed correctly for shared Redis.
- **Files:** `server/server.js`.
- **Interview note:** this is the “graceful degradation” pattern — Redis is an optimization, not a hard dependency.

#### 4.1.4 Unbounded request bodies and HTML error pages — **medium**

- **Problem:** `express.json()` used the 100 kB default while the report endpoint posts analysis JSON; malformed JSON and Multer failures returned Express's default HTML error page instead of a JSON API error.
- **Fix:**
  - `express.json({ limit: '1mb' })`.
  - Centralized error handler that maps:
    - `MulterError` → `413` for file size, `400` otherwise,
    - `entity.too.large` → `413`,
    - `entity.parse.failed` → `400`,
    - CORS rejection → `403`,
    - anything else → `500` with a generic message (details logged server-side only).
  - Guarded with `res.headersSent` so a failed stream doesn't try to send a second response.
- **Files:** `server/server.js`.

#### 4.1.5 Weak auth validation and an OAuth-only login crash — **high**

- **Problem:**
  - Register accepted missing fields, short passwords, invalid emails, and only checked for duplicate email (not username).
  - Login called `bcrypt.compare(password, undefined)` for Google-only accounts, which throws.
- **Fix:**
  - Register: trim/normalize input, require username (3–30 chars), valid email, password ≥ 8 chars; reject duplicate email **or** username with one query.
  - Login: require both fields; only compare when a password hash exists.
  - `User.comparePassword` also returns `false` when `this.password` is missing.
- **Files:** `server/routes/auth.js`, `server/models/User.js`.
- **Tests:** `server/__tests__/auth.test.js` updated — missing-field registration now expects `400` with a “required” message instead of the old `500`.

#### 4.1.6 Report endpoint accepted any session and trusted client data — **high**

- **Problem:** `POST /api/report/generate` generated a PDF from whatever payload the client sent, without checking that the `sessionId` belonged to the requesting user. A user could render another user's data (or arbitrary content) and get an official-looking report. It also produced blank sections when the client omitted analysis data.
- **Fix:**
  - Require `sessionId`.
  - Verify session ownership against `req.user.id`.
  - Prefer server-side cached ATS/skill/interview/chat data; fall back to the request payload only when cache is empty.
  - Derive resume/JD filenames from the session's stored files.
  - Guard against writing a JSON error after the PDF stream has started.
- **Files:** `server/routes/reportRoutes.js`.
- **Interview note:** “never trust the client for authorization decisions” — ownership is checked against the database, not a client-supplied user id.

---

### 4.2 Data lifecycle & correctness

#### 4.2.1 Re-uploading a document duplicated files and leaked vectors — **high**

- **Problem:** Uploading a second resume appended a new file entry to the session. The old file's document chunks stayed in `vectors.json` forever and could still be retrieved by RAG, so the model could answer using an outdated resume.
- **Fix:**
  - Reject any `type` other than `resume`/`jd`.
  - Reject files with fewer than 20 readable characters.
  - When a file of the same type exists, remove its old metadata **and** delete its vector chunks via the new `removeDocuments(docIds)`.
  - Clear all derived state (`cachedAtsData`, `cachedSkillGapData`, `cachedInterviewData`, `suggestions`, `coverLetter`, `conversationHistory`) and invalidate Redis session/analysis/chat caches.
  - Map unreadable-document errors to `400` instead of `500`.
- **Files:** `server/controllers/analyzeController.js`, `server/utils/vectorStore.js`.

#### 4.2.2 Deleting a session left vectors and chat history behind — **medium**

- **Problem:** `DELETE /api/sessions/:id` removed the Mongo session and Redis keys but left the vector chunks on disk. The new chat clear endpoint had the same gap.
- **Fix:** Collect `docId`s before deletion, remove vectors, and invalidate chat history. Added `DELETE /api/chat/:sessionId` (`clearChat`) that clears both MongoDB history and Redis cache.
- **Files:** `server/controllers/analyzeController.js`, `server/routes/api.js`.
- **Tests:** 2 new tests in `server/__tests__/chat.test.js` (401 without auth, 404 for unknown session).

#### 4.2.3 “Regenerate” was ignored because the cache flag was never sent — **high (UX)**

- **Problem:** The server caches interview prep unless `forceRefresh` is in the body, but the client never sent it. Clicking “Regenerate” returned the exact same questions.
- **Fix:**
  - `runInterviewPrep(forceRefresh)` and `runAnalysis(forceRefresh)` now forward the flag.
  - `InterviewPrepPage` passes `questions.length > 0` so the first generation uses cache and a deliberate regenerate bypasses it.
  - Added an in-flight ref to `runAnalysis` to prevent StrictMode double-invocation / overlapping pages from firing duplicate LLM calls.
- **Files:** `client/src/context/SessionContext.jsx`, `client/src/pages/InterviewPrepPage.jsx`.

#### 4.2.4 Cover letter disappeared on reload — **medium**

- **Problem:** The server persisted `Session.coverLetter`, but the cached endpoint didn't return it and the client never restored it. Navigating away lost the generated letter.
- **Fix:**
  - `/api/analyze/cached/:sessionId` now returns `coverLetter` for both Redis and MongoDB paths.
  - `CoverLetterPage` loads the saved draft when the session becomes ready, resets state when switching sessions, and ignores late responses after unmount.
- **Files:** `server/routes/analyzeRoutes.js`, `client/src/pages/CoverLetterPage.jsx`.

#### 4.2.5 PDF extraction collapsed all line breaks — **medium**

- **Problem:** `sanitizePdfText` split on whitespace and rejoined with spaces, destroying paragraph and bullet structure. Downstream features that depend on lines (bullet suggestions, per-line formatting checks, chunking) received one giant line.
- **Fix:** Filter garbage **per line**, then join lines with `\n`. Extracted the filter into `isMeaningfulWord` for readability. The same token rules are preserved (encoding names, font names, hex noise, 1-character tokens).
- **Files:** `server/utils/textExtractor.js`.

#### 4.2.6 Vector chunking could exceed the chunk size — **medium**

- **Problem:** `chunkText` only split on blank lines. A PDF extracted as one large paragraph produced a single oversized chunk, defeating retrieval granularity and embedding limits.
- **Fix:**
  - Trim/filter paragraphs.
  - Added `splitLongParagraph` that splits oversized paragraphs on word boundaries at `maxChars`.
  - Flush logic guarantees no chunk exceeds the limit (except a single word longer than the limit).
  - Always returns at least one chunk for non-empty text.
- **Files:** `server/utils/vectorStore.js`.

---

### 4.3 Reliability

#### 4.3.1 SSE cover-letter stream corrupted across network chunks — **high**

- **Problem:** Each TCP chunk was split on `\n` and parsed independently. A JSON event split across two chunks was dropped or mis-parsed, truncating the letter. Writes after client disconnect could also throw.
- **Fix:**
  - Maintain an `sseBuffer`; only parse complete lines and keep the trailing partial line for the next chunk.
  - `flushHeaders()` so proxies start streaming immediately.
  - Central `send()` helper that no-ops after close.
  - Handle `[DONE]`, flush any remaining buffered event on `end`, and always end the response exactly once.
  - Mark closed on `req.close`, `end`, and `error`.
  - Sanitize the PDF filename (`filename="cover-letter-<slug>.pdf"`) to avoid header injection / invalid characters.
- **Files:** `server/controllers/coverLetterController.js`.

#### 4.3.2 Startup and health check hid a dead database — **medium**

- **Problem:** `mongoose.connect` was fire-and-forget; the server reported healthy even if the DB was down, and `/health` always returned `{status:'ok'}`.
- **Fix:**
  - Await the connection before `listen`.
  - In production, exit if the DB cannot be reached; in development, warn and continue.
  - `/health` returns `200`/`503` and reports `database` and `redis` separately.
  - Exported `app` for testability.
- **Files:** `server/server.js`.

#### 4.3.3 Auth context crashed on corrupted localStorage — **medium**

- **Problem:** `JSON.parse(localStorage.getItem('user'))` ran without a guard. A malformed value crashed the provider and blank-screened the app.
- **Fix:** `try/catch`, validate the parsed value is an object, otherwise clear the token/user keys and continue logged out.
- **Files:** `client/src/context/AuthContext.jsx`.

#### 4.3.4 Google Sign-In button raced the async GIS script — **medium**

- **Problem:** The effect returned early if `window.google` wasn't ready. The script is loaded with `async defer`, so on slow networks the button never rendered.
- **Fix:** Try immediately, listen for the script's `load` event, and poll every 300 ms for up to 15 seconds as a fallback. Cleanup removes the listener/timers and guards against setting state after unmount. Button width is clamped to 200–400 px.
- **Files:** `client/src/components/Auth/GoogleSignInButton.jsx`.

#### 4.3.5 Chat duplicate sends and a non-persistent “clear” — **medium**

- **Problem:** Pressing send twice while a request was in flight created duplicate turns. “Clear conversation” only changed local state, so a reload restored the old thread from MongoDB.
- **Fix:** `handleSend` returns early while `loading`. `clearConversation` calls the new `DELETE /api/chat/:sessionId` first, then resets UI state.
- **Files:** `client/src/components/ChatInterface.jsx`.

#### 4.3.6 Defensive UI rendering and stuck upload state — **low**

- **Problem:**
  - `ATSScoreCard` destructured `breakdown` and read sub-fields directly. A partial/missing payload caused `undefined` math or a render crash.
  - `FileUpload` built a `FormData` object it never used, didn't await `onUpload` (so errors were never caught), and had no size limit/drop rejection UI.
  - `SuggestionsPanel` made a redundant `/api/sessions` call just to check the session existed.
- **Fix:**
  - `breakdown = data.breakdown || {}` and `|| 0` fallbacks on every category (plus legacy `semanticSimilarity` fallback).
  - `FileUpload`: 5 MB `maxSize`, `onDropRejected` message, `await onUpload`, removed dead `FormData`/unused import/`type` prop.
  - `SuggestionsPanel`: removed the redundant fetch.
- **Files:** `client/src/components/ATSScoreCard.jsx`, `client/src/components/FileUpload.jsx`, `client/src/components/SuggestionsPanel.jsx`.

---

### 4.4 LLM cost and prompt safety

- **Problem:** Uploads are allowed up to 5 MB, but document text was interpolated directly into prompts. A large PDF could exceed the model context, produce provider errors, or create an unexpectedly large bill. Chat accepted arbitrary roles (including client-supplied `system`) and unlimited message length / question length.
- **Fix:**
  - New `server/utils/llmInput.js` with centralized `LIMITS` (resume 6000, JD 4000, question 2000, history message 4000, personal notes 300) and `clampText(value, max)`.
  - Applied to:
    - `coverLetterService` (resume, JD, personal notes),
    - `interviewPrepService` (resume, JD),
    - `suggestionService` (resume, JD; skills capped at 50 each),
    - `skillGapService` (document text).
  - Chat: clamp the question, whitelist `user`/`assistant` roles (dropping `system`), coerce/clamp message content, keep only the last 20 messages.
  - Suggestions route sanitizes `matchedSkills`/`missingSkills` (strings only, trimmed, ≤100 chars, ≤50 items).
  - Skill extraction now actually applies the existing `filterGarbageSkills` filter, and comparison prompts are bounded to 80 JD / 120 resume skills.
- **Files:** `server/utils/llmInput.js`, `server/controllers/analyzeController.js`, `server/routes/analyzeRoutes.js`, `server/services/*.js`.

---

### 4.5 Report correctness

- **Problem:** The PDF report's breakdown used wrong denominators/fields (`keywordMatch /30`, `semanticSimilarity /50`, `formatting /20`) that did not match the scorer (`keywordMatch /25`, `semanticAlignment /30`, `experienceRelevance /20`, `formatting /15`, `quantifiableImpact /10`). The categories summed to 100 but showed the wrong values.
- **Fix:** Print all five categories with the correct maxima, matching `atsScoringService`.
- **Files:** `server/services/reportService.js`.

---

### 4.6 Tests, CI, Docker, docs

- **Tests:** auth missing-field expectation corrected to `400`; 2 new clear-chat route tests. Total now **47**.
- **CI:** removed a duplicate test step (the job ran `npm test` and then `npm run test:coverage`; coverage already runs the tests).
- **Docker:** `RUN mkdir -p data` instead of the non-existent `data/vectors` directory, matching where `vectors.json` is actually written.
- **Docs:** README now references the actual model (`google/gemini-2.5-flash`), accurate test counts, Redis as optional, and points at env templates. Added `.env.example` and `server/.env.example` so contributors can configure without copying real secrets.
- **Files:** `server/__tests__/auth.test.js`, `server/__tests__/chat.test.js`, `.github/workflows/ci.yml`, `server/Dockerfile`, `README.md`, `.env.example`, `server/.env.example`.

---

### 4.7 Repository cleanup

Removed files that were not needed to build, run, or review the project. Local backups were kept outside the repository.

- `server/data/vectors.json` — runtime data containing personal information, purged from history.
- `PRD.md`, `SPRINT_PROGRESS.md` — internal planning and sprint notes.
- `files.txt`, `progress.txt` — stray scratch files.
- `do_commits.ps1` — one-off script used to fabricate dated commits.
- `loom_video_script.md` — personal demo script.
- `server/debug.js`, `server/output.txt`, `server/test_redis_e2e.js`, `server/test_session.js`, `server/__tests__/scraperService.test.js` — throwaway debugging artifacts and a test for a service that no longer exists.
- `docs/screenshots/` — old screenshots, no longer referenced.
- `client/README.md` (Vite boilerplate), `client/src/App.css`, `client/src/assets/react.svg`, `client/public/vite.svg` — unused boilerplate assets.

All of the above were also removed from git history so they cannot be recovered from old commits on GitHub. Commit author emails were replaced with GitHub's private noreply address, and the repository's local git config now uses that address for future commits.

---

## 5. Why these were the right fixes (design reasoning)

1. **Availability over strictness for Redis.** Redis is optional in this app. A hard dependency would turn a cache outage into an API outage. The hybrid store keeps limits working (per-instance) instead of failing open or crashing.
2. **Server as the source of truth.** Reports, cached analysis, and chat history are all verified/rehydrated from MongoDB. The client becomes a view, not an authority.
3. **Invalidate at the write boundary.** Every mutation that changes inputs (upload, delete, clear) explicitly invalidates session, analysis, and chat caches plus vector chunks. This is easier to reason about than TTL-only expiry.
4. **Bound every LLM input.** One shared helper means a new service can't accidentally reintroduce unbounded prompts.
5. **Streaming parsers must be incremental.** SSE/JSON events can split across packets; buffering complete lines is the standard fix and is worth calling out in interviews.

---

## 6. Remaining recommendations (not implemented)

### 6.1 Purge the PII from git history (completed)

`server/data/vectors.json` was removed from every commit using a history rewrite, and the rewritten history was force-pushed. The same pass removed the obsolete scratch files listed in §4.7 and replaced the personal email in commit metadata with GitHub's noreply address. Old commit SHAs are no longer reachable from any branch.

If you clone an older copy of this repository, delete it and re-clone; old clones still contain the original objects locally. GitHub may retain unreachable objects in its cache for a short period, but they are no longer part of the repository's history. If you also published this history to another remote, force-push the rewritten branch there as well.

Rotating any keys that were ever exposed is still good hygiene, even though `.env` files were verified as never tracked.

### 6.2 Other follow-ups

- **Client bundle size:** the single 688 kB chunk triggers Vite's warning. Route-level `React.lazy` + `manualChunks` (vendor split) would improve first load.
- **Refresh-token rotation / revocation:** tokens are issued but there is no rotation or denylist on logout.
- **Upload hardening:** validate magic bytes (not just MIME/extension), scan for malware, and consider extracting text in a worker to avoid blocking the event loop.
- **Observability:** structured logging + request IDs; currently `console.error`.
- **Test coverage:** SSE buffering, upload replacement, and report authorization are verified by review and existing suites but would benefit from dedicated integration tests with mocked LLM streams.
- **Rate-limit keying:** limits are per-IP. If the app is used behind shared NAT, consider keying authenticated requests by user ID.

---

## 7. Interview talking points

### 7.1 60-second summary

> “I audited a MERN resume-analysis app end to end and found issues in five areas: privacy, authorization, data lifecycle, streaming reliability, and LLM cost control. The most serious was real PII committed to the repo; I untracked it and documented a history purge. I replaced reflected CORS with an allowlist, fixed a rate-limiter initialization bug that silently disabled Redis, added ownership checks to report generation, and made uploads replace old vectors instead of leaking them. On the reliability side I fixed SSE chunk-boundary parsing, added guarded auth/storage parsing, and prevented duplicate LLM calls. I also capped all prompt inputs with a shared helper and corrected the PDF report's score breakdown. Lint, build, and 47 server tests are green.”

### 7.2 How I approached the audit

1. Mapped the request lifecycle: browser → routes → controllers → services → Mongo/Redis/vector store → LLM.
2. Looked for **trust boundaries** (client input, uploads, auth, report payloads) and **state transitions** (upload replace, delete, cache invalidation).
3. Checked **failure modes** (Redis down, DB down, malformed storage, partial network chunks).
4. Verified with the existing toolchain before and after, then documented each fix with its root cause.

### 7.3 Likely questions and answers

**Q: Why not just delete `vectors.json`?**
A: It's the runtime store for an active dev environment; deleting it would discard the user's local data. Untracking preserves local state while stopping new commits. History purge is a separate, destructive operation that needs coordination.

**Q: Why keep an in-memory rate-limit fallback? Is that not inconsistent?**
A: It's a deliberate trade-off. Redis gives shared limits across instances; memory guarantees the API still enforces *something* during a Redis outage. The store re-checks availability per request, so it upgrades automatically when Redis reconnects.

**Q: How do you prevent stale analysis after re-upload?**
A: The server removes old vectors, nulls all cached analysis fields, clears suggestions/cover letter/chat history, and invalidates the Redis keys. The client also resets its context state on upload. Both layers agree on the new baseline.

**Q: What was the actual SSE bug?**
A: The code split each network chunk on newlines and parsed every line as a complete event. TCP can split an SSE event anywhere, so JSON was truncated and dropped. Buffering complete lines and carrying the partial tail forward fixes it.

**Q: How do you bound LLM cost?**
A: A shared `clampText` helper truncates each document to a per-field limit before prompt construction, history is capped to the last 20 messages with roles whitelisted, and endpoint-level rate limits cap LLM-heavy calls per hour.

**Q: What would you do next?**
A: Add route-level code splitting, refresh-token rotation, upload magic-byte validation, and integration tests for the SSE/upload/report paths.

---

## 8. File inventory

**New**
- `server/utils/llmInput.js`
- `.env.example`
- `server/.env.example`

**Modified — server**
- `server/server.js`
- `server/models/User.js`
- `server/routes/auth.js`
- `server/routes/api.js`
- `server/routes/analyzeRoutes.js`
- `server/routes/reportRoutes.js`
- `server/controllers/analyzeController.js`
- `server/controllers/coverLetterController.js`
- `server/services/coverLetterService.js`
- `server/services/interviewPrepService.js`
- `server/services/skillGapService.js`
- `server/services/suggestionService.js`
- `server/services/reportService.js`
- `server/utils/textExtractor.js`
- `server/utils/vectorStore.js`
- `server/__tests__/auth.test.js`
- `server/__tests__/chat.test.js`
- `server/Dockerfile`

**Modified — client**
- `client/src/context/AuthContext.jsx`
- `client/src/context/SessionContext.jsx`
- `client/src/pages/InterviewPrepPage.jsx`
- `client/src/pages/CoverLetterPage.jsx`
- `client/src/components/ChatInterface.jsx`
- `client/src/components/ATSScoreCard.jsx`
- `client/src/components/FileUpload.jsx`
- `client/src/components/SuggestionsPanel.jsx`
- `client/src/components/Auth/GoogleSignInButton.jsx`

**Modified — repo / docs**
- `.gitignore`
- `.github/workflows/ci.yml`
- `README.md`

**Untracked (staged deletion)**
- `server/data/vectors.json` — remains on disk, removed from the git index

---

*Status: all fixes committed and pushed. PII and obsolete files purged from git history. Verification: client lint ✅, client build ✅, server tests 47/47 ✅.*

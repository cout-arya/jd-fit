<div align="center">

<img src="client/public/favicon.png" alt="JDFit logo" width="72" />

# JDFit

**AI-powered resume and job description analyzer**

Upload a resume and a job description. Get an ATS score, a skill gap analysis, resume rewrites,
interview questions, a cover letter and a chat that answers from your own documents.

[![CI/CD](https://github.com/cout-arya/jd-fit/actions/workflows/ci.yml/badge.svg)](https://github.com/cout-arya/jd-fit/actions/workflows/ci.yml)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-20-5FA04E?logo=nodedotjs&logoColor=white)
![Express](https://img.shields.io/badge/Express-5-000000?logo=express&logoColor=white)
![MongoDB](https://img.shields.io/badge/MongoDB-7-47A248?logo=mongodb&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-ready-2496ED?logo=docker&logoColor=white)

[**Live demo**](https://resume-analyser-1-hg6s.onrender.com/) ·
[Walkthrough](#application-walkthrough) ·
[Architecture](#architecture) ·
[Getting started](#getting-started) ·
[API reference](#api-reference)

<br />

<img src="docs/images/01-landing.webp" alt="JDFit landing page" width="900" />

</div>

---

## Table of contents

- [Overview](#overview)
- [Features](#features)
- [Application walkthrough](#application-walkthrough)
- [Technology stack](#technology-stack)
- [Architecture](#architecture)
- [How it works](#how-it-works)
- [Data model](#data-model)
- [Getting started](#getting-started)
- [Configuration](#configuration)
- [API reference](#api-reference)
- [Security](#security)
- [Testing and CI](#testing-and-ci)
- [Deployment and operations](#deployment-and-operations)
- [Project structure](#project-structure)
- [Known limitations](#known-limitations)

---

## Overview

Many companies screen resumes with an Applicant Tracking System (ATS) before a person reads them. Candidates rarely learn why they were filtered out or what to change.

JDFit compares a resume with one specific job description and answers three questions:

| Question | Where JDFit answers it |
|---|---|
| **How well do I match this job?** | ATS Score, Skill Gap |
| **What should I change?** | Suggestions, Cover Letter |
| **How do I prepare?** | Interview Prep, Career Chat |

## Features

| Feature | What it does |
|---|---|
| **ATS score** | Scores the resume out of 100 across five weighted dimensions, with matched and missing keywords and a written summary. |
| **Skill gap analysis** | Sorts the job's skills into matched, partial and missing, with advice for each missing skill. |
| **Resume suggestions** | Rewrites weak bullet points. Rewrites that claim a known skill or a number the resume does not mention are rejected. |
| **Interview preparation** | Generates eight likely questions with type, difficulty and an answer strategy based on the resume. |
| **Cover letter** | Streams a tailored letter as it is written, in a formal, confident or concise tone. Editable, with TXT and PDF export. |
| **Career chat** | Answers questions about the uploaded documents and shows the passages it used. |
| **PDF report** | Combines the score, skill gap, interview questions and chat highlights in one file. |
| **Session history** | Saves every analysis, so reopening a session needs no new AI calls. |

---

## Application walkthrough

> The screenshots show the real application with a fictional candidate and company.

### User journey

```mermaid
flowchart LR
    A([Sign in]) --> B[Upload resume]
    B --> C[Upload job description]
    C --> D{Choose an analysis}
    D --> E[ATS Score]
    D --> F[Skill Gap]
    D --> G[Suggestions]
    D --> H[Interview Prep]
    D --> I[Cover Letter]
    D --> J[Career Chat]
    E & F & H --> K([PDF report])
    I --> L([TXT or PDF letter])
    G --> M([Improved resume])
```

### 1. Sign in

Continue with Google, or register with an email address and password.

<p align="center"><img src="docs/images/02-sign-in.webp" alt="Sign-in page with Google and email options" width="760" /></p>

### 2. Upload the documents

Add a resume and a job description as PDF or DOCX files of up to 5 MB each. The analysis pages unlock once both are uploaded.

<p align="center"><img src="docs/images/03-upload.webp" alt="Analyzer page with two upload areas" width="760" /></p>

### 3. Check the ATS score

See the total score, how each of the five dimensions contributed, and what to improve first.

<p align="center"><img src="docs/images/04-ats-score.webp" alt="ATS score of 63 out of 100 with a breakdown by dimension" width="760" /></p>

### 4. Find the skill gaps

Partial matches show the related skill you already have. Open a missing skill to see advice on closing the gap.

<p align="center"><img src="docs/images/05-skill-gap.webp" alt="Matched, partial and missing skills" width="760" /></p>

### 5. Improve the resume

Each suggestion shows the original line, the reason for the change and a rewrite to copy.

<p align="center"><img src="docs/images/06-suggestions.webp" alt="Original resume lines next to suggested rewrites" width="760" /></p>

### 6. Prepare for the interview

Questions are written for this resume and this job. Each one opens to show an answer strategy.

<p align="center"><img src="docs/images/07-interview-prep.webp" alt="Interview questions with one answer strategy open" width="760" /></p>

### 7. Generate a cover letter

Choose a tone, add anything you want to highlight, then edit the result and download it.

<p align="center"><img src="docs/images/08-cover-letter.webp" alt="Cover letter form and the generated letter" width="760" /></p>

### 8. Ask the career chat

Answers come from the uploaded documents, with the source passages listed below. The relevance badge shows how closely the best passage matches the wording of the question. It does not rate the answer.

<p align="center"><img src="docs/images/09-career-chat.webp" alt="Chat answer with its source passages" width="760" /></p>

### 9. Download the report

<p align="center"><img src="docs/images/10-pdf-report.webp" alt="Two pages of the PDF analysis report" width="760" /></p>

### On mobile

<p align="center"><img src="docs/images/11-mobile.webp" alt="Upload, ATS score and skill gap pages on a phone" width="760" /></p>

---

## Technology stack

| Layer | Technologies |
|---|---|
| **Frontend** | React 19, Vite 5, Tailwind CSS 3, React Router 7, Framer Motion, Axios |
| **Backend** | Node.js 20, Express 5, Mongoose 9, Multer, PDFKit |
| **AI** | OpenRouter API: `google/gemini-3.1-flash-lite` for text, `openai/text-embedding-3-small` for embeddings |
| **Data** | MongoDB 7; Redis 7 (optional) for caching and shared rate limits |
| **Document parsing** | pdf-parse, Mammoth |
| **Authentication** | JWT access and refresh tokens, Argon2id, Google Identity Services |
| **Observability** | Pino JSON logs, request IDs, p50 and p95 latency per route |
| **Testing and delivery** | Jest, Supertest, mongodb-memory-server, GitHub Actions, Docker, Render |

## Architecture

```mermaid
flowchart TB
    subgraph Client["Client: React and Vite, in the browser"]
        direction LR
        UI[Pages and<br/>components] --> CTX[Auth and<br/>session state] --> AX[API client]
    end

    subgraph Server["Server: Express API"]
        MW["Logging, CORS, rate limits, token check"]
        RT[Routes and controllers]
        SV["Analysis services<br/>score, skills, suggestions,<br/>interview, cover letter"]
        VS[Vector store<br/>for the chat]
        LLM[AI client with<br/>circuit breaker]
        MW --> RT
        RT --> SV --> LLM
        RT --> VS --> LLM
    end

    DB[(MongoDB)]
    RD[(Redis<br/>optional)]
    OR{{OpenRouter<br/>AI models}}
    GG{{Google sign-in}}

    Client -- "HTTPS" --> MW
    MW -.-> RD
    RT -.-> RD
    RT --> DB
    VS --> DB
    LLM --> OR
    Client -- "Sign-in" --> GG
```

**Design decisions**

- **Redis is optional.** Without it, the API reads from MongoDB and keeps rate limits in memory.
- **Embeddings live in MongoDB.** The server keeps no documents on disk, so several instances can run side by side.
- **All AI calls go through one client.** Timeouts, model choice and outage handling are defined in a single place.
- **Estimates are never saved.** If the AI fails during an analysis, the user gets a simpler fallback result, and the next visit tries again.

---

## How it works

### Analysis requests and caching

ATS Score, Skill Gap and Interview Prep share this flow. A saved result is returned without calling the AI.

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant C as Client
    participant A as API
    participant R as Redis
    participant M as MongoDB
    participant AI as OpenRouter

    User->>C: Open an analysis page
    C->>A: POST /api/analyze/score
    A->>A: Check access
    A->>R: Look up cached result
    alt Cached in Redis
        R-->>A: Result
    else Saved in MongoDB
        A->>M: Load saved result
        M-->>A: Result
        A->>R: Cache for 24 hours
    else Not analyzed yet
        A->>AI: Run the analysis
        AI-->>A: Structured result
        A->>M: Save result
        A->>R: Cache for 24 hours
    end
    A-->>C: JSON result
    C-->>User: Show the analysis
```

Uploading a new file to a session clears every result made from the old one. Results that finish after a file was replaced are not saved.

### ATS scoring

```mermaid
flowchart LR
    CV[/Resume text/] --> K & S & E & F & I
    JD[/Job description/] --> K & S & E

    K["Keyword match<br/><b>25 points</b>"]
    S["Semantic alignment<br/><b>30 points</b>"]
    E["Experience relevance<br/><b>20 points</b>"]
    F["Formatting<br/><b>15 points</b>"]
    I["Quantifiable impact<br/><b>10 points</b>"]

    K & S & E & F & I --> T(["Total out of 100<br/>and summary"])
```

| Dimension | Points | How it is measured |
|---|:---:|---|
| Keyword match | 25 | The AI extracts keywords from the job description. The code then looks for them in the resume, as whole words or close word forms. |
| Semantic alignment | 30 | Embedding similarity between the resume and each part of the job description. |
| Experience relevance | 20 | The AI compares roles, seniority and domain. |
| Formatting | 15 | Rule-based: key sections, contact details and bullet points. |
| Quantifiable impact | 10 | Rule-based: percentages, amounts of money and action verbs. |

### Career chat (retrieval-augmented generation)

Documents are split into chunks of up to 500 characters and indexed the first time a question is asked, not on upload.

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant A as API
    participant V as Vector store
    participant M as MongoDB
    participant AI as OpenRouter

    User->>A: Ask a question
    A->>V: Search the session's documents
    V->>M: Load the document index
    opt Document not indexed yet
        V->>V: Split into chunks
        V->>AI: Create embeddings for the chunks
        AI-->>V: Vectors
        V->>M: Store chunks and vectors
    end
    V->>AI: Create an embedding for the question
    AI-->>V: Vector
    V-->>A: 5 most similar chunks
    A->>AI: Question, chunks and recent conversation
    AI-->>A: Answer
    A->>M: Save the conversation
    A-->>User: Answer with sources and relevance
```

### Suggestions that stay truthful

People paste these rewrites into real applications, so the prompt alone is not trusted. The server checks every suggestion against the resume.

```mermaid
flowchart TD
    A[AI proposes rewrites] --> B["Drop rewrites that<br/>misquote the resume"]
    B --> C["Drop rewrites that add<br/>a skill or number"]
    C --> D{"Any left?"}
    D -- Yes --> E([Show them to the user])
    D -- "No, first attempt" --> F["Tell the AI<br/>what it invented"]
    F --> A
    D -- "No, second attempt" --> G([Ask the user to try again])
```

If the AI finds nothing to improve, the page says so. Where a figure would help, the AI writes a placeholder such as `[X%]` for the candidate to fill in.

### Authentication

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant A as API
    participant M as MongoDB

    C->>A: Email and password, or Google credential
    A->>M: Find or create the user
    A->>M: Store the SHA-256 hash of the refresh token
    A-->>C: Access token (1 hour) and refresh token (7 days)

    C->>A: Request with an expired access token
    A-->>C: 401 Unauthorized
    C->>A: POST /api/auth/refresh
    A->>M: Is this refresh token still active?
    A-->>C: New access token
    C->>A: Repeat the original request
    A-->>C: Response

    C->>A: POST /api/auth/logout
    A->>M: Revoke this device's refresh token
```

---

## Data model

```mermaid
erDiagram
    USER ||--o{ SESSION : owns
    SESSION ||--o{ FILE : contains
    SESSION ||--o{ MESSAGE : "chat history"
    SESSION ||--o{ SUGGESTION : has
    FILE ||--o| DOCUMENT_INDEX : "indexed as"

    USER {
        ObjectId _id PK
        string username UK
        string email UK
        string password "Argon2id hash, empty for Google users"
        string googleId
        string[] refreshTokenHashes "one per device, up to 10"
    }
    SESSION {
        string sessionId UK
        ObjectId userId FK
        object cachedAtsData
        object cachedSkillGapData
        object cachedInterviewData
        string coverLetter
        date lastActiveAt
    }
    FILE {
        string docId
        string type "resume or jd"
        string filename
        string text
    }
    MESSAGE {
        string role "user or assistant"
        string content
    }
    SUGGESTION {
        string id
        string originalBullet
        string rewrittenBullet
        string confidence
        boolean accepted
    }
    DOCUMENT_INDEX {
        string docId UK
        object[] chunks "text and embedding"
        date lastUsedAt "removed after 30 unused days"
    }
```

`FILE`, `MESSAGE` and `SUGGESTION` are embedded in the session document. The other entities are separate collections.

---

## Getting started

### Prerequisites

- [Node.js](https://nodejs.org/) 20.19 or later
- [MongoDB](https://www.mongodb.com/), local or Atlas
- An [OpenRouter](https://openrouter.ai/) API key with credits
- Optional: Redis, and a Google OAuth client ID for Google sign-in

### Run locally

**1. Clone the repository and install the dependencies**

```bash
git clone https://github.com/cout-arya/jd-fit.git
cd jd-fit
npm install --prefix server
npm install --prefix client
```

**2. Create the server settings**

```bash
cp server/.env.example server/.env
```

Open `server/.env` and fill in the values described under [Configuration](#configuration). To generate a secret, run this once for each of the two JWT secrets:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

**3. Start the API and the client in two terminals**

```bash
cd server
npm run dev
```

```bash
cd client
npm run dev
```

Open **http://localhost:3005**. The API runs at `http://localhost:4000`.

### Run with Docker

Docker Compose starts MongoDB, Redis, the API and the client.

```bash
cp .env.example .env
docker compose up --build
```

Set the OpenRouter key and both JWT secrets in the root `.env` first. Then open **http://localhost**. The API runs at `http://localhost:5000`.

## Configuration

**Server** (`server/.env`)

| Variable | Required | Description |
|---|:---:|---|
| `OPENROUTER_API_KEY` | Yes | Key for all AI features. |
| `MONGO_URI` | Yes | MongoDB connection string. |
| `JWT_SECRET` | Yes | Signs access tokens. Use a long random value. |
| `JWT_REFRESH_SECRET` | Yes | Signs refresh tokens. Use a different random value. |
| `PORT` | No | API port. Use `4000` locally, which the client expects. The default is `5000`. |
| `REDIS_URL` | No | Redis connection string. Upstash needs `rediss://`. |
| `GOOGLE_CLIENT_ID` | No | Enables Google sign-in. |
| `OPENROUTER_MODEL` | No | Another OpenRouter chat model. |
| `APP_URL` | No | Public address of the API, sent to OpenRouter. |
| `ALLOWED_ORIGINS` | No | Extra browser origins that may call the API, separated by commas. |
| `LOG_LEVEL` | No | `debug`, `info` (default), `warn` or `error`. |

> Without the JWT secrets, the server creates new ones on every start and everyone is signed out.

**Client** (`client/.env`, optional, read at build time)

| Variable | Description |
|---|---|
| `VITE_API_URL` | Address of the API. Default: `http://localhost:4000`. |
| `VITE_GOOGLE_CLIENT_ID` | Same value as `GOOGLE_CLIENT_ID`. The Google button is hidden without it. |

---

## API reference

Every endpoint except `/health` and `/api/auth/*` needs an `Authorization: Bearer <access token>` header.

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/auth/register` | Create an account |
| `POST` | `/api/auth/login` | Sign in with email and password |
| `POST` | `/api/auth/google` | Sign in with a Google credential |
| `POST` | `/api/auth/refresh` | Get a new access token |
| `POST` | `/api/auth/logout` | Revoke this device's refresh token |
| `POST` | `/api/upload` | Upload a resume or job description |
| `GET` | `/api/sessions` | List sessions, 20 per page; use `?before=` for older ones |
| `DELETE` | `/api/sessions/:sessionId` | Delete a session and its data |
| `GET` | `/api/analyze/cached/:sessionId` | Load all saved results |
| `POST` | `/api/analyze/score` | ATS score |
| `POST` | `/api/analyze/skills` | Skill gap analysis |
| `POST` | `/api/analyze/interview-prep` | Interview questions |
| `POST` | `/api/analyze/suggestions` | Resume suggestions |
| `PATCH` | `/api/analyze/suggestions/:sessionId/:suggestionId` | Mark a suggestion as used |
| `POST` | `/api/chat` | Ask a question |
| `DELETE` | `/api/chat/:sessionId` | Clear the conversation |
| `POST` | `/api/cover-letter/generate` | Stream a cover letter (Server-Sent Events) |
| `POST` | `/api/cover-letter/download-pdf` | Export a cover letter as PDF |
| `POST` | `/api/report/generate` | Download the analysis report as PDF |
| `GET` | `/health` | Database and Redis status |

**Rate limits**

| Scope | Limit per IP address |
|---|---|
| Authentication | 20 requests per 15 minutes |
| AI endpoints | 50 requests per hour, shared by all AI features |
| All API requests | 500 requests per hour |

## Security

- **Passwords** are hashed with Argon2id. Older bcrypt hashes are upgraded at the next sign-in.
- **Refresh tokens** are stored only as hashes and can be revoked for each device.
- **Sessions** are checked for ownership on every request, before any cached data is returned.
- **Google accounts** are linked only when Google has verified the email address.
- **Browser access** is limited to a list of allowed origins.
- **Input** is limited in size, and document text is shortened before it is sent to the AI.
- **Secrets** are read from environment variables. `.env` files are ignored by Git.

Resume and job description text is sent to OpenRouter for analysis. Deleting a session removes its documents, results and search index from JDFit.

## Testing and CI

The server has 128 tests in 11 suites. They use an in-memory MongoDB and a simulated AI, so they need no database or API key.

```bash
cd server
npm test                 # run all tests
npm run test:coverage    # include a coverage report
```

```bash
cd client
npm run lint
npm run build
```

GitHub Actions runs these checks on every pull request to `main` and every push to `main`:

```mermaid
flowchart LR
    P([Pull request or push]) --> B[Server tests]
    P --> F[Client lint and build]
    B & F --> D[Build Docker images]
    D --> R([Ready to merge or deploy])
```

## Deployment and operations

The live demo runs on [Render](https://render.com/) as a static site (client) and a web service (API). These settings work for your own deployment:

| Service | Root directory | Build command | Start command or publish directory |
|---|---|---|---|
| API | `server` | `npm ci` | `npm start` |
| Client | `client` | `npm ci && npm run build` | `dist` |

- **Routing:** rewrite all client paths to `/index.html`, so that reloading a page works.
- **Health check:** use `/health`. It answers 503 while the database is down.
- **Safe deploys:** set auto-deploy to run only after the CI checks pass.
- **Logs:** each line is a JSON object. Every response has an `X-Request-Id` header; search for that ID to follow a request.
- **Latency:** p50 and p95 response times for each route are logged every 10 minutes.
- **AI outages:** after 8 failed calls in a row, AI calls pause for 30 seconds, so users get an answer right away.
- **Scaling:** use Redis when running several instances, so they share their rate limits.

## Project structure

```text
jd-fit/
├── client/                  React application
│   └── src/
│       ├── components/      Reusable interface components
│       ├── context/         Authentication and session state
│       ├── pages/           Landing page and dashboard pages
│       └── utils/           API client, streaming, downloads
├── server/                  Express API
│   ├── __tests__/           Jest test suites
│   ├── controllers/         Uploads, chat, sessions, cover letter
│   ├── middleware/          Token check, request logging
│   ├── models/              User, Session, DocumentIndex
│   ├── routes/              API routes
│   ├── services/            Scoring, skill gap, suggestions, reports
│   └── utils/               AI client, caches, text extraction, vector store
├── docs/images/             README screenshots
├── .github/workflows/       CI pipeline
└── docker-compose.yml       MongoDB, Redis, API and client
```

## Known limitations

- Scanned documents are not supported, because there is no text recognition (OCR).
- PDF files are read up to page 50. Long documents are shortened before the AI analyzes them.
- The score is JDFit's own estimate. Real ATS products use their own rules.
- AI output can still overstate experience. Check every line before you use it.

---

<div align="center">

Built by [cout-arya](https://github.com/cout-arya)

</div>

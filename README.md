# 🧠 Smart Resume & JD Analyzer (v3.0)

**🌐 Live Demo:** [https://resume-analyser-1-hg6s.onrender.com/](https://resume-analyser-1-hg6s.onrender.com/)


![SmartMatch AI](https://img.shields.io/badge/Status-Production%20Ready-success)
![Version](https://img.shields.io/badge/Version-3.0-blue)
![Stack](https://img.shields.io/badge/Stack-MERN-informational)
![AI](https://img.shields.io/badge/AI-RAG%20%2B%20Gemini%202.5%20Flash-orange)

A production-ready, RAG-powered web application that intelligently analyzes resumes against job descriptions, providing **multi-dimensional ATS compatibility scores**, **skill gap analysis**, **tailored interview preparation**, and **contextual Q&A insights** through natural language queries.

---

## 🌟 Key Features (v3.0 Upgrades)

- **🤖 Multi-Dimensional ATS Scoring:** Evaluates Keyword Match (25%), Semantic Alignment (30%), Experience Relevance (20%), Formatting Quality (15%), and Quantifiable Impact (10%).
- **💡 Resume Bullet Suggestion Engine:** LLM-powered suggestions with hallucination validation using Levenshtein similarity to directly improve your ATS fit.
- **🧠 Advanced Skill Gap Analysis:** AI-driven categorization of matched, partial, and missing skills with actionable suggestions. Smart filtering of PDF artifacts.
- **✉️ Cover Letter Generator:** Streaming Server-Sent Events (SSE) AI generation with customizable tones (Formal, Confident, Concise) and instant PDF export.

- **💬 Interactive RAG Q&A:** Threaded conversational memory with predefined suggestion chips and LLM-powered context awareness.
- **🎯 Interview Prep Generation:** Automatically generates behavioral, technical, and situational interview questions with difficulty levels and answering strategies.
- **📄 Downloadable PDF Reports:** Professional A4-formatted ATS, Skill Gap, and Cover Letter reports for offline sharing.
- **🔒 Secure Architecture:** JWT-based authentication with auto-refreshing tokens, CORS whitelisting, tiered rate limiting, and MongoDB-backed session persistence.

---

## 🛠️ Technology Stack

- **Frontend:** React 19, Vite, Tailwind CSS, Framer Motion, Lucide React, Axios
- **Backend:** Node.js 20, Express 5, Mongoose 9, JWT, PDFKit, Multer
- **AI / LLM Layer:** OpenRouter API (`google/gemini-3.1-flash-lite` by default, configurable via `OPENROUTER_MODEL`)
- **Vector Search:** Cosine Similarity via Custom Embedding Store (`openai/text-embedding-3-small`)
- **Database:** MongoDB Atlas / Local MongoDB
- **Testing:** Jest, Supertest, MongoDB Memory Server (6 suites / 47 tests passing)
- **DevOps:** Docker, Docker Compose, GitHub Actions (CI/CD)

---

## 🚀 Quick Start

### Prerequisites
- Node.js (v18+)
- MongoDB (Local or Atlas URI)
- OpenRouter API Key

### 1. Clone & Install
```bash
git clone https://github.com/yourusername/resume-analyzer.git
cd resume-analyzer

# Install backend dependencies
cd server
npm install

# Install frontend dependencies
cd ../client
npm install
```

### 2. Environment Variables
Copy the templates and fill in your values:
```bash
cp server/.env.example server/.env
cp .env.example .env          # only needed for docker-compose
```
`server/.env`:
```env
PORT=4000
OPENROUTER_API_KEY=your_openrouter_key
# Optional: any OpenRouter chat model ID (defaults to google/gemini-3.1-flash-lite)
OPENROUTER_MODEL=google/gemini-3.1-flash-lite
MONGO_URI=mongodb://localhost:27017/resume-analyzer
# Upstash: rediss://default:<password>@<instance>.upstash.io:6379
REDIS_URL=redis://localhost:6379
APP_URL=http://localhost:4000
JWT_SECRET=your_jwt_secret
JWT_REFRESH_SECRET=your_refresh_secret
GOOGLE_CLIENT_ID=your_google_client_id
ALLOWED_ORIGINS=http://localhost:5173,http://localhost:3000,http://localhost:3005,https://resume-analyser-1-hg6s.onrender.com
```
Redis is optional — the API automatically falls back to in-memory caches and rate limits if it is unreachable. For Upstash, use `rediss://default:<password>@<instance>.upstash.io:6379` (TLS is required). Localhost and the deployed demo frontend are always allowed by CORS; `ALLOWED_ORIGINS` adds extra origins such as a custom domain.

### 3. Run Locally
**Terminal 1 (Backend):**
```bash
cd server
npm run dev
```

**Terminal 2 (Frontend):**
```bash
cd client
npm run dev
```
*App will run at `http://localhost:3005`.*

### 4. Run via Docker
```bash
docker-compose up --build
```

---

## 🧪 Testing

The backend includes a comprehensive Jest test suite using `mongodb-memory-server` for isolated integration testing.

```bash
cd server
npm test
# To generate a coverage report:
npm run test:coverage
```

## 📁 Project Structure

```text
resume-analyzer/
├── client/                 # React 19 Frontend
│   ├── src/
│   │   ├── components/     # UI Components (ATSScoreCard, FileUpload, etc.)
│   │   ├── context/        # Auth & Session React Contexts
│   │   ├── pages/          # Dashboard, InterviewPrep, Landing Pages
│   │   └── index.css       # Tailwind & Global Styles
├── server/                 # Node.js + Express Backend
│   ├── __tests__/          # Jest Test Suites
│   ├── controllers/        # Request Handlers (Analyze, Auth)
│   ├── models/             # Mongoose Schemas (User, Session)
│   ├── routes/             # Express API Routers
│   ├── services/           # Core Logic (ATS, Skill Gap, Interview Prep, PDF)
│   └── utils/              # PDF Parsers, Vector Store
├── docker-compose.yml      # Multi-container Orchestration
├── PRD.md                  # Product Requirements Document
└── SPRINT_PROGRESS.md      # v3.0 Upgrade Sprint Log
```

---
*Developed with focus on code quality, security, and exceptional user experience.*

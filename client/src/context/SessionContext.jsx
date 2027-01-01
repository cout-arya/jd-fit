import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from './AuthContext';
import { getErrorMessage } from '../utils/apiClient';
import { readCoverLetterStream } from '../utils/coverLetterStream';

const SessionContext = createContext(null);

const ACTIVE_SESSION_KEY = 'jdfit_active_session';

const byLastActive = (a, b) => new Date(b.lastActiveAt) - new Date(a.lastActiveAt);

/** Everything derived from the uploaded documents. */
const EMPTY_RESULTS = {
    atsData: null,
    skillGapData: null,
    interviewData: null,
    suggestions: null,
    coverLetter: '',
    chatMessages: [], // { role: 'user' | 'assistant' | 'system', content, ... }
};

export const SessionProvider = ({ children }) => {
    const { api } = useAuth();

    const [sessionId, setSessionId] = useState(null);
    const [files, setFiles] = useState({}); // { resume?: { name }, jd?: { name } }
    const [pastSessions, setPastSessions] = useState([]);
    const [loadingSessions, setLoadingSessions] = useState(true);
    const [hasMoreSessions, setHasMoreSessions] = useState(false);
    const [loadingMoreSessions, setLoadingMoreSessions] = useState(false);

    const [results, setResults] = useState(EMPTY_RESULTS);
    // Loading and error state per task: { [name]: { loading, error } }
    const [tasks, setTasks] = useState({});

    // Names of the tasks running for the current documents. Replaced by a new Set
    // when the documents change, which marks all earlier tasks as outdated.
    const runningRef = useRef(new Set());
    const sessionIdRef = useRef(null);
    const uploadQueueRef = useRef(Promise.resolve());

    const isReady = Boolean(sessionId && files.resume && files.jd);
    const { chatMessages } = results;

    const fetchSessions = useCallback(async () => {
        const { data, headers } = await api.get('/api/sessions');
        setPastSessions(data);
        setHasMoreSessions(headers['x-has-more'] === 'true');
        return data;
    }, [api]);

    /** Add the next page of older sessions to the history. */
    const loadMoreSessions = useCallback(async () => {
        setLoadingMoreSessions(true);
        try {
            const { data, headers } = await api.get('/api/sessions', {
                params: { before: pastSessions.at(-1).lastActiveAt },
            });
            setPastSessions(prev => {
                const known = new Set(prev.map(session => session.sessionId));
                return [...prev, ...data.filter(session => !known.has(session.sessionId))];
            });
            setHasMoreSessions(headers['x-has-more'] === 'true');
        } catch (error) {
            console.error('Failed to fetch older sessions:', error); // the button stays for another try
        } finally {
            setLoadingMoreSessions(false);
        }
    }, [api, pastSessions]);

    /**
     * Show a session (or none) and drop everything about the previous documents.
     * @param {string|null} id
     * @param {Object | ((files: Object) => Object)} nextFiles
     */
    const showSession = useCallback((id, nextFiles) => {
        sessionIdRef.current = id;
        setSessionId(id);
        setFiles(nextFiles);
        if (id) localStorage.setItem(ACTIVE_SESSION_KEY, id);
        else localStorage.removeItem(ACTIVE_SESSION_KEY);

        runningRef.current = new Set();
        setTasks({});
        setResults(EMPTY_RESULTS);
    }, []);

    /**
     * Run a request about the current documents, tracking its state in `tasks`.
     * Does nothing if the same task is already running.
     *
     * @param {string} name
     * @param {(apply: (update: Object | ((results: Object) => Object)) => void) => Promise<void>} request
     *   Calls `apply` to merge its outcome into the results. Updates that arrive
     *   after the documents changed are ignored.
     * @param {string} errorMessage - Used when the server gives no reason
     */
    const runTask = useCallback(async (name, request, errorMessage) => {
        const running = runningRef.current;
        if (running.has(name)) return;
        running.add(name);

        const isCurrent = () => runningRef.current === running;
        const apply = update => {
            if (!isCurrent()) return;
            setResults(prev => ({ ...prev, ...(typeof update === 'function' ? update(prev) : update) }));
        };

        setTasks(prev => ({ ...prev, [name]: { loading: true, error: null } }));
        let error = null;
        try {
            await request(apply);
        } catch (err) {
            console.error(`Task "${name}" failed:`, err);
            error = getErrorMessage(err, errorMessage);
        }

        running.delete(name);
        if (isCurrent()) setTasks(prev => ({ ...prev, [name]: { loading: false, error } }));
    }, []);

    // ─── Sessions ────────────────────────────────────────────────────────────

    const newSession = useCallback(() => showSession(null, {}), [showSession]);

    /** Open a past session and restore its saved results without calling the LLM. */
    const loadSession = useCallback((session) => {
        const restored = {};
        for (const { type, filename } of session.files) restored[type] = { name: filename };
        showSession(session.sessionId, restored);

        runTask('restore', async (apply) => {
            const { data } = await api.get(`/api/analyze/cached/${session.sessionId}`);
            apply({
                atsData: data.atsData,
                skillGapData: data.skillGapData,
                interviewData: data.interviewData,
                suggestions: data.suggestionsData?.suggestions ?? null,
                coverLetter: data.coverLetter || '',
                chatMessages: data.conversationHistory,
            });
        });
    }, [api, showSession, runTask]);

    /** Remove a session from the history at once, and put it back if that fails. */
    const deleteSession = useCallback(async (session) => {
        const id = session.sessionId;
        setPastSessions(prev => prev.filter(other => other.sessionId !== id));
        try {
            await api.delete(`/api/sessions/${id}`);
            if (id === sessionIdRef.current) newSession();
        } catch (error) {
            console.error('Failed to delete session:', error);
            setPastSessions(prev => [...prev, session].sort(byLastActive));
            alert(getErrorMessage(error, 'Failed to delete the session. Please try again.'));
        }
    }, [api, newSession]);

    // On load, fetch the history and reopen the last active session.
    useEffect(() => {
        let cancelled = false;
        // Uploads wait for this, so they join the reopened session.
        uploadQueueRef.current = fetchSessions()
            .then(sessions => {
                if (cancelled) return;
                const activeId = localStorage.getItem(ACTIVE_SESSION_KEY);
                const active = sessions.find(session => session.sessionId === activeId);
                if (active) loadSession(active);
            })
            .catch(error => console.error('Failed to fetch sessions:', error))
            .finally(() => { if (!cancelled) setLoadingSessions(false); });
        return () => { cancelled = true; };
    }, [fetchSessions, loadSession]);

    /**
     * Upload a document into the current session.
     * Uploads run one at a time: the first one creates the session that the
     * second one has to join.
     * @returns {Promise<void>} Rejects if the upload fails
     */
    const uploadDocument = useCallback((file, type) => {
        const upload = async () => {
            const targetId = sessionIdRef.current;
            const formData = new FormData();
            formData.append('type', type);
            if (targetId) formData.append('sessionId', targetId);
            formData.append('file', file);

            const { data } = await api.post('/api/upload', formData);

            // Leave the screen alone if the user opened another session meanwhile.
            if (sessionIdRef.current === targetId) {
                const uploaded = { [type]: { name: file.name } };
                // The server starts a new session if the old one no longer exists.
                showSession(data.sessionId, prev =>
                    data.sessionId === targetId ? { ...prev, ...uploaded } : uploaded);
            }
            fetchSessions().catch(error => console.error('Failed to fetch sessions:', error));
        };

        const result = uploadQueueRef.current.then(upload);
        uploadQueueRef.current = result.catch(() => {});
        return result;
    }, [api, showSession, fetchSessions]);

    // ─── Analysis ────────────────────────────────────────────────────────────

    /** Load the ATS score and skill gap; the server reuses saved results. */
    const runAnalysis = useCallback(() => {
        runTask('ats', async (apply) => {
            const { data } = await api.post('/api/analyze/score', { sessionId });
            apply({ atsData: data });
        }, 'Failed to calculate your ATS score. Please try again.');

        runTask('skillGap', async (apply) => {
            const { data } = await api.post('/api/analyze/skills', { sessionId });
            apply({ skillGapData: data });
        }, 'Failed to analyze your skill gaps. Please try again.');
    }, [api, sessionId, runTask]);

    const runInterviewPrep = useCallback((forceRefresh) => runTask('interview', async (apply) => {
        const { data } = await api.post('/api/analyze/interview-prep', { sessionId, forceRefresh });
        apply({ interviewData: data });
    }, 'Failed to generate questions. Please try again.'), [api, sessionId, runTask]);

    const runSuggestions = useCallback(() => runTask('suggestions', async (apply) => {
        const { data } = await api.post('/api/analyze/suggestions', { sessionId });
        apply({ suggestions: data.suggestions });
    }, 'Failed to generate suggestions. Please try again.'), [api, sessionId, runTask]);

    /** Remember that the user copied a suggestion. */
    const acceptSuggestion = useCallback((id) => {
        setResults(prev => ({
            ...prev,
            suggestions: prev.suggestions?.map(suggestion =>
                suggestion.id === id ? { ...suggestion, accepted: true } : suggestion) ?? null,
        }));
        api.patch(`/api/analyze/suggestions/${sessionId}/${id}`)
            .catch(error => console.error('Failed to save accepted suggestion:', error));
    }, [api, sessionId]);

    // ─── Cover letter ────────────────────────────────────────────────────────

    const setCoverLetter = useCallback(
        coverLetter => setResults(prev => ({ ...prev, coverLetter })),
        []
    );

    const runCoverLetter = useCallback((options) => runTask('coverLetter', async (apply) => {
        const response = await api.post('/api/cover-letter/generate', { sessionId, ...options }, {
            adapter: 'fetch', // XHR cannot stream
            responseType: 'stream',
        });
        let text = '';
        for await (const content of readCoverLetterStream(response.data)) {
            text += content;
            apply({ coverLetter: text });
        }
    }, 'Failed to generate cover letter. Please try again.'), [api, sessionId, runTask]);

    // ─── Chat ────────────────────────────────────────────────────────────────

    const sendMessage = useCallback((question) => runTask('chat', async (apply) => {
        const addMessage = message => apply(prev => ({ chatMessages: [...prev.chatMessages, message] }));

        addMessage({ role: 'user', content: question });
        try {
            const { data } = await api.post('/api/chat', { sessionId, question });
            addMessage({
                role: 'assistant',
                content: data.answer,
                citations: data.citations,
                relevanceScore: data.topRelevanceScore,
            });
        } catch (error) {
            console.error('Chat failed:', error);
            addMessage({
                role: 'system',
                content: getErrorMessage(error, 'Error generating response. Please try again.'),
            });
        }
    }), [api, sessionId, runTask]);

    const clearChat = useCallback(() => runTask('clearChat', async (apply) => {
        apply({ chatMessages: [] });
        try {
            await api.delete(`/api/chat/${sessionId}`);
        } catch (error) {
            apply({ chatMessages });
            throw error;
        }
    }, 'Failed to clear the conversation. Please try again.'), [api, sessionId, chatMessages, runTask]);

    const value = useMemo(() => ({
        sessionId, files, isReady, pastSessions, loadingSessions, hasMoreSessions, loadingMoreSessions, tasks, ...results,
        loadMoreSessions, loadSession, newSession, deleteSession, uploadDocument,
        runAnalysis, runInterviewPrep, runSuggestions, acceptSuggestion,
        runCoverLetter, setCoverLetter, sendMessage, clearChat,
    }), [
        sessionId, files, isReady, pastSessions, loadingSessions, hasMoreSessions, loadingMoreSessions, tasks, results,
        loadMoreSessions, loadSession, newSession, deleteSession, uploadDocument,
        runAnalysis, runInterviewPrep, runSuggestions, acceptSuggestion,
        runCoverLetter, setCoverLetter, sendMessage, clearChat,
    ]);

    return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
};

// eslint-disable-next-line react-refresh/only-export-components
export const useSession = () => useContext(SessionContext);

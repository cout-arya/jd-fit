import axios from 'axios';

export const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:4000';

// An analysis is several AI calls, each of which the server gives up to a minute.
const REQUEST_TIMEOUT_MS = 3 * 60 * 1000;

/** Get the server's error message from a failed request, if it sent one. */
export function getErrorMessage(error, fallback) {
    return error.response?.data?.error || fallback;
}

/**
 * Create an Axios instance that sends the access token and renews it when it
 * has expired.
 * @param {() => void} onSessionExpired - Called when the user has to sign in again
 */
export function createApiClient(onSessionExpired) {
    const api = axios.create({ baseURL: API_URL, timeout: REQUEST_TIMEOUT_MS });
    let refreshing = null;

    // Requests that fail at the same time share one refresh.
    const refreshAccessToken = () => {
        refreshing ??= axios
            .post(`${API_URL}/api/auth/refresh`, { refreshToken: localStorage.getItem('refreshToken') })
            .then(({ data }) => localStorage.setItem('accessToken', data.accessToken))
            .finally(() => { refreshing = null; });
        return refreshing;
    };

    api.interceptors.request.use(config => {
        const token = localStorage.getItem('accessToken');
        if (token) config.headers.Authorization = `Bearer ${token}`;
        return config;
    });

    api.interceptors.response.use(undefined, async error => {
        const request = error.config;
        if (error.response?.status !== 401 || request.retried) throw error;

        try {
            await refreshAccessToken();
        } catch (refreshError) {
            // Only sign out if the server rejected the token. A network problem,
            // rate limit or server error is temporary.
            if ([400, 401].includes(refreshError.response?.status)) onSessionExpired();
            throw error;
        }
        return api({ ...request, retried: true });
    });

    return api;
}

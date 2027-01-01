import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import axios from 'axios';
import { API_URL, createApiClient } from '../utils/apiClient';

const AuthContext = createContext(null);

const STORAGE_KEYS = ['accessToken', 'refreshToken', 'user', 'jdfit_active_session'];

function clearStorage() {
    STORAGE_KEYS.forEach(key => localStorage.removeItem(key));
}

function readStoredUser() {
    try {
        const user = JSON.parse(localStorage.getItem('user'));
        if (user && typeof user === 'object' && localStorage.getItem('accessToken')) return user;
    } catch {
        // Corrupted storage — treat as signed out instead of crashing the app.
    }
    clearStorage();
    return null;
}

export const AuthProvider = ({ children }) => {
    const [user, setUser] = useState(readStoredUser);

    const endSession = useCallback(() => {
        clearStorage();
        setUser(null);
    }, []);

    // Axios instance for every request that needs a signed-in user
    const api = useMemo(() => createApiClient(endSession), [endSession]);

    /** Call an auth endpoint that returns tokens and a user, and sign them in. */
    const authenticate = useCallback(async (endpoint, credentials) => {
        const { data } = await axios.post(`${API_URL}/api/auth/${endpoint}`, credentials);
        localStorage.setItem('accessToken', data.accessToken);
        localStorage.setItem('refreshToken', data.refreshToken);
        localStorage.setItem('user', JSON.stringify(data.user));
        setUser(data.user);
    }, []);

    const value = useMemo(() => ({
        user,
        api,
        login: (email, password) => authenticate('login', { email, password }),
        register: (username, email, password) => authenticate('register', { username, email, password }),
        googleLogin: credential => authenticate('google', { credential }),
        logout: () => {
            const refreshToken = localStorage.getItem('refreshToken');
            endSession();
            // Sign out here right away; revoking the token can finish in the background.
            axios.post(`${API_URL}/api/auth/logout`, { refreshToken }).catch(() => {});
        },
    }), [user, api, authenticate, endSession]);

    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

// eslint-disable-next-line react-refresh/only-export-components
export const useAuth = () => useContext(AuthContext);

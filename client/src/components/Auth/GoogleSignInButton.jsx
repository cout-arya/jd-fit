import React, { useEffect, useRef, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID;

const GoogleSignInButton = () => {
    const { googleLogin } = useAuth();
    const navigate = useNavigate();
    const buttonRef = useRef(null);
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);

    const handleGoogleResponse = useCallback(async (response) => {
        setError('');
        setLoading(true);
        try {
            await googleLogin(response.credential);
            navigate('/dashboard', { replace: true });
        } catch (err) {
            console.error('Google login failed:', err);
            setError(err.response?.data?.error || 'Google sign-in failed. Please try again.');
        } finally {
            setLoading(false);
        }
    }, [googleLogin, navigate]);

    useEffect(() => {
        if (!GOOGLE_CLIENT_ID) return undefined;

        let cancelled = false;
        let didInit = false;
        let intervalId = null;
        let timeoutId = null;

        const initialize = () => {
            if (cancelled || didInit) return true;
            if (!window.google?.accounts?.id) return false;

            didInit = true;
            window.google.accounts.id.initialize({
                client_id: GOOGLE_CLIENT_ID,
                callback: handleGoogleResponse,
                auto_select: false,
                cancel_on_tap_outside: true
            });

            // Render the Google-styled button
            if (buttonRef.current) {
                const width = Math.max(200, Math.min(400, buttonRef.current.offsetWidth || 320));
                window.google.accounts.id.renderButton(buttonRef.current, {
                    theme: 'outline',
                    size: 'large',
                    width,
                    text: 'continue_with',
                    shape: 'rectangular',
                    logo_alignment: 'left'
                });
            }
            return true;
        };

        // The GIS script is loaded with `async defer`, so it may not be ready
        // on first render. Try immediately, then react to the script load and
        // poll briefly as a fallback.
        if (initialize()) {
            return () => { cancelled = true; };
        }

        const script = document.querySelector('script[src*="accounts.google.com/gsi/client"]');
        const handleScriptLoad = () => initialize();
        if (script) script.addEventListener('load', handleScriptLoad);

        intervalId = setInterval(() => {
            if (initialize() && intervalId) {
                clearInterval(intervalId);
                intervalId = null;
            }
        }, 300);

        timeoutId = setTimeout(() => {
            if (intervalId) {
                clearInterval(intervalId);
                intervalId = null;
            }
        }, 15000);

        return () => {
            cancelled = true;
            if (script) script.removeEventListener('load', handleScriptLoad);
            if (intervalId) clearInterval(intervalId);
            if (timeoutId) clearTimeout(timeoutId);
        };
    }, [handleGoogleResponse]);

    if (!GOOGLE_CLIENT_ID) {
        return null; // Don't render if no client ID configured
    }

    return (
        <div className="w-full">
            {error && (
                <div className="bg-red-50 border border-red-200 text-red-600 px-3 py-2 rounded-lg text-xs mb-3">
                    {error}
                </div>
            )}
            <div
                ref={buttonRef}
                className={`w-full flex justify-center ${loading ? 'opacity-50 pointer-events-none' : ''}`}
            />
        </div>
    );
};

export default GoogleSignInButton;

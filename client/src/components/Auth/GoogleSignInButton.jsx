import { useEffect, useRef, useState, useCallback } from 'react';
import { useAuth } from '../../context/AuthContext';
import { getErrorMessage } from '../../utils/apiClient';

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID;

const GoogleSignInButton = () => {
    const { googleLogin } = useAuth();
    const buttonRef = useRef(null);
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);

    const handleGoogleResponse = useCallback(async (response) => {
        setError('');
        setLoading(true);
        try {
            await googleLogin(response.credential); // the route then redirects to the dashboard
        } catch (err) {
            console.error('Google login failed:', err);
            setError(getErrorMessage(err, 'Google sign-in failed. Please try again.'));
            setLoading(false);
        }
    }, [googleLogin]);

    useEffect(() => {
        if (!GOOGLE_CLIENT_ID) return undefined;

        let cancelled = false;
        let didInit = false;
        let intervalId = null;
        let timeoutId = null;
        let resizeTimer = null;
        let renderedWidth = 0;

        // Google draws the button at a fixed width, so draw it again when the
        // available width changes.
        const renderButton = () => {
            const container = buttonRef.current;
            if (cancelled || !didInit || !container) return;
            const width = Math.max(200, Math.min(400, container.offsetWidth || 320));
            if (width === renderedWidth) return;
            renderedWidth = width;
            container.replaceChildren();
            window.google.accounts.id.renderButton(container, {
                theme: 'outline',
                size: 'large',
                width,
                text: 'continue_with',
                shape: 'rectangular',
                logo_alignment: 'left'
            });
        };

        const resizeObserver = new ResizeObserver(() => {
            clearTimeout(resizeTimer);
            resizeTimer = setTimeout(renderButton, 150);
        });
        if (buttonRef.current) resizeObserver.observe(buttonRef.current);

        const stopResizing = () => {
            resizeObserver.disconnect();
            clearTimeout(resizeTimer);
        };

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

            renderButton();
            return true;
        };

        // The GIS script is loaded with `async defer`, so it may not be ready
        // on first render. Try immediately, then react to the script load and
        // poll briefly as a fallback.
        if (initialize()) {
            return () => {
                cancelled = true;
                stopResizing();
            };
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
            stopResizing();
            if (script) script.removeEventListener('load', handleScriptLoad);
            if (intervalId) clearInterval(intervalId);
            if (timeoutId) clearTimeout(timeoutId);
        };
    }, [handleGoogleResponse]);

    if (!GOOGLE_CLIENT_ID) {
        return null; // Don't render if no client ID configured
    }

    return (
        <div className="mb-6">
            {error && (
                <div className="bg-red-50 border border-red-200 text-red-600 px-3 py-2 rounded-lg text-xs mb-3">
                    {error}
                </div>
            )}
            <div
                ref={buttonRef}
                className={`w-full flex justify-center ${loading ? 'opacity-50 pointer-events-none' : ''}`}
            />

            {/* Divider */}
            <div className="relative mt-6">
                <div className="absolute inset-0 flex items-center">
                    <div className="w-full border-t-2 border-zinc-100"></div>
                </div>
                <div className="relative flex justify-center">
                    <span className="px-4 py-1 bg-zinc-100 rounded-full text-zinc-500 font-bold text-xs uppercase tracking-wider">or email</span>
                </div>
            </div>
        </div>
    );
};

export default GoogleSignInButton;

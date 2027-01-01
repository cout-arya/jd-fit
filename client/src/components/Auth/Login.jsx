import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Lock, LogIn, Mail } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { getErrorMessage } from '../../utils/apiClient';
import AuthLayout, { AuthField } from './AuthLayout';

const Login = () => {
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);
    const { login } = useAuth();

    const handleSubmit = async (e) => {
        e.preventDefault();
        setError('');
        setLoading(true);
        try {
            await login(email, password); // the route then redirects to the dashboard
        } catch (err) {
            setError(getErrorMessage(err, 'Could not reach the server. Please try again.'));
            setLoading(false);
        }
    };

    return (
        <AuthLayout
            icon={LogIn}
            title="Welcome Back"
            subtitle="Ready to align your resume with the perfect job?"
            badge="Ace your next interview."
            error={error}
            loading={loading}
            submitLabel="Login securely"
            onSubmit={handleSubmit}
            footer={<>
                Don't have an account?{' '}
                <Link to="/signup" className="text-zinc-900 font-black hover:text-lime-600 transition-colors underline decoration-2 underline-offset-4">
                    Create one
                </Link>
            </>}
        >
            <AuthField label="Email Address" icon={Mail} type="email" autoComplete="email" placeholder="name@company.com" value={email} onChange={setEmail} />
            <AuthField label="Password" icon={Lock} type="password" autoComplete="current-password" placeholder="••••••••" value={password} onChange={setPassword} />
        </AuthLayout>
    );
};

export default Login;

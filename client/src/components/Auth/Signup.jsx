import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Lock, Mail, User, UserPlus } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { getErrorMessage } from '../../utils/apiClient';
import AuthLayout, { AuthField } from './AuthLayout';

const Signup = () => {
    const [username, setUsername] = useState('');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);
    const { register } = useAuth();

    const handleSubmit = async (e) => {
        e.preventDefault();
        setError('');
        setLoading(true);
        try {
            await register(username, email, password); // the route then redirects to the dashboard
        } catch (err) {
            setError(getErrorMessage(err, 'Could not reach the server. Please try again.'));
            setLoading(false);
        }
    };

    return (
        <AuthLayout
            icon={UserPlus}
            title="Create Account"
            subtitle="Join JDFit — AI-Powered Resume Analysis."
            badge="Start your journey today."
            error={error}
            loading={loading}
            submitLabel="Create Account"
            onSubmit={handleSubmit}
            footer={<>
                Already have an account?{' '}
                <Link to="/login" className="text-zinc-900 font-black hover:text-lime-600 transition-colors underline decoration-2 underline-offset-4">
                    Login here
                </Link>
            </>}
        >
            {/* Limits match the server's validation */}
            <AuthField label="Username" icon={User} type="text" autoComplete="username" placeholder="john_doe" minLength={3} maxLength={30} value={username} onChange={setUsername} />
            <AuthField label="Email Address" icon={Mail} type="email" autoComplete="email" placeholder="name@company.com" value={email} onChange={setEmail} />
            <AuthField label="Password" icon={Lock} type="password" autoComplete="new-password" placeholder="At least 8 characters" minLength={8} value={password} onChange={setPassword} />
        </AuthLayout>
    );
};

export default Signup;

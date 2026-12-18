import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTheme } from 'next-themes';
import { useAuth } from '../context/useAuth';
import { isAxiosError } from 'axios';
import { toast } from 'sonner';
import type { ApiErrorBody } from '../lib/api';
import ThemeToggle from '../components/auth/ThemeToggle';
import AuthBackdrop from '../components/auth/AuthBackdrop';
import '../styles/auth-rework.css';

const Login: React.FC = () => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
  const { login, user, isAuthenticated, isValidating } = useAuth();
  const { resolvedTheme } = useTheme();
  const brandLogo = resolvedTheme === 'dark' ? '/dentalyze/light.png' : '/dentalyze/dark.png';

  useEffect(() => {
    if (isValidating || !isAuthenticated) {
      return;
    }

    if (user?.role === 'dentist') {
      navigate('/dentist', { replace: true });
      return;
    }

    if (user?.role === 'patient') {
      navigate('/patient', { replace: true });
      return;
    }

    if (user?.role === 'admin') {
      navigate('/admin', { replace: true });
    }
  }, [isAuthenticated, isValidating, navigate, user?.role]);

  const getErrorMessage = (error: unknown, fallback: string) => {
    const data = isAxiosError<ApiErrorBody>(error) ? error.response?.data : undefined;
    if (!data) return fallback;
    if (typeof data === 'string') return data;
    if (data.detail) return data.detail;
    if (Array.isArray(data.username)) return data.username.join(', ');
    return fallback;
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const success = await login(username, password);
      if (!success) {
        toast.error('Invalid credentials or server error');
        return;
      }
      toast.success('Login successful!');
      const role = localStorage.getItem('user_role');
      if (role === 'dentist') {
        navigate('/dentist', { replace: true });
      } else {
        navigate('/patient', { replace: true });
      }
    } catch (error: unknown) {
      console.error(error);
      toast.error(getErrorMessage(error, 'Invalid credentials or server error'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="authx-page">
      <AuthBackdrop />
      <div className="authx-shell">
        <header className="authx-topbar">
          <Link to="/" className="authx-brand">
            <span className="authx-brand-logo-shell">
              <img className="authx-brand-logo" src={brandLogo} alt="Dentalyze" width={2000} height={2000} />
            </span>
          </Link>
          <ThemeToggle />
        </header>

        <main className="authx-main">
          <section className="authx-panel" aria-labelledby="login-form-title">
            <h1 id="login-form-title" className="authx-form-title">Welcome back</h1>
            <p className="authx-form-subtitle">Enter your credentials to continue.</p>
            <form onSubmit={handleLogin} className="authx-form-grid">
              <div className="authx-field">
                <label className="form-label" htmlFor="username">Username or email</label>
                <input
                  id="username"
                  name="username"
                  className="form-control"
                  type="text"
                  autoComplete="username"
                  placeholder="dr.smith or dr.smith@clinic.com"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                />
              </div>

              <div className="authx-field">
                <label className="form-label" htmlFor="password">Password</label>
                <input
                  id="password"
                  name="password"
                  className="form-control"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </div>

              <div className="authx-cta">
                <button
                  type="submit"
                  className="btn btn--primary btn--lg btn--full"
                  disabled={loading}
                  aria-busy={loading || undefined}
                >
                  {loading ? (
                    <>
                      <span className="authx-spinner keep-motion" aria-hidden="true" />
                      Logging in…
                    </>
                  ) : (
                    'Log in'
                  )}
                </button>
                <div className="authx-inline-actions">
                  <button type="button" className="btn btn--ghost" onClick={() => navigate('/')}>
                    Back to home
                  </button>
                  <button type="button" onClick={() => navigate('/signup')} className="authx-link">
                    New here? Create account
                  </button>
                </div>
              </div>
            </form>
          </section>

          <section className="authx-statement" aria-labelledby="login-heading">
            <p className="authx-kicker">Clinical intelligence</p>
            <h2 id="login-heading" className="authx-heading">Sign in and continue patient care with confidence.</h2>
            <p className="authx-copy">
              Access appointments, AI report workflows, and secure dentist-patient communication from one workspace.
            </p>
            <ul className="authx-feature-list">
              <li className="authx-feature-item">Real-time case status tracking</li>
              <li className="authx-feature-item">HIPAA-minded workflow structure</li>
              <li className="authx-feature-item">Secure role-based dashboards</li>
            </ul>
          </section>
        </main>
      </div>
    </div>
  );
};

export default Login;

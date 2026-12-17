import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTheme } from 'next-themes';
import { isAxiosError } from 'axios';
import api, { type ApiErrorBody } from '../lib/api';
import { toast } from 'sonner';
import ThemeToggle from '../components/auth/ThemeToggle';
import AuthBackdrop from '../components/auth/AuthBackdrop';
import '../styles/auth-rework.css';

const RegisterDentist: React.FC = () => {
  const navigate = useNavigate();
  const { resolvedTheme } = useTheme();
  const brandLogo = resolvedTheme === 'dark' ? '/dentalyze/light.png' : '/dentalyze/dark.png';
  const [loading, setLoading] = useState(false);
  const [formData, setFormData] = useState({
    username: '',
    email: '',
    password: '',
    full_name: '',
    location: '',
    contact_number: ''
  });

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFormData({
      ...formData,
      [e.target.name]: e.target.value
    });
  };

  const getErrorMessage = (error: unknown, fallback: string) => {
    const data = isAxiosError<ApiErrorBody>(error) ? error.response?.data : undefined;
    if (!data) return fallback;
    if (typeof data === 'string') return data;
    if (data.detail) return data.detail;

    const parts: string[] = [];
    for (const [key, value] of Object.entries(data)) {
      if (Array.isArray(value)) {
        parts.push(`${key}: ${value.join(', ')}`);
      } else if (typeof value === 'string') {
        parts.push(`${key}: ${value}`);
      }
    }

    return parts.length ? parts.join(' | ') : fallback;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    const payload = {
      username: formData.username,
      email: formData.email,
      password: formData.password,
      full_name: formData.full_name,
      location: formData.location,
      contact_number: formData.contact_number
    };

    try {
      await api.post('dentists/register/', payload);
      toast.success('Dentist registered successfully! Please login.');
      navigate('/login');
    } catch (error) {
      console.error(error);
      toast.error(getErrorMessage(error, 'Registration failed. Please check your inputs.'));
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

        <main className="authx-main authx-main--single">
          <section className="authx-panel" aria-labelledby="register-dentist-title">
            <h1 id="register-dentist-title" className="authx-form-title">Register as dentist</h1>
            <p className="authx-form-subtitle">Create your professional account to manage patients.</p>
            <form onSubmit={handleSubmit} className="authx-form-grid">
              <div className="authx-row-2">
                <div className="authx-field">
                  <label className="form-label" htmlFor="rd-full_name">Full name</label>
                  <input id="rd-full_name" name="full_name" className="form-control" autoComplete="name" value={formData.full_name} onChange={handleChange} required />
                </div>
                <div className="authx-field">
                  <label className="form-label" htmlFor="rd-username">Username</label>
                  <input id="rd-username" name="username" className="form-control" autoComplete="username" value={formData.username} onChange={handleChange} required />
                </div>
              </div>
              <div className="authx-row-2">
                <div className="authx-field">
                  <label className="form-label" htmlFor="rd-email">Email</label>
                  <input id="rd-email" name="email" type="email" className="form-control" autoComplete="email" value={formData.email} onChange={handleChange} required />
                </div>
                <div className="authx-field">
                  <label className="form-label" htmlFor="rd-password">Password</label>
                  <input id="rd-password" name="password" type="password" className="form-control" autoComplete="new-password" value={formData.password} onChange={handleChange} required />
                </div>
              </div>
              <div className="authx-row-2">
                <div className="authx-field">
                  <label className="form-label" htmlFor="rd-location">Clinic location</label>
                  <input id="rd-location" name="location" className="form-control" value={formData.location} onChange={handleChange} required />
                </div>
                <div className="authx-field">
                  <label className="form-label" htmlFor="rd-contact_number">Contact number</label>
                  <input id="rd-contact_number" name="contact_number" type="tel" className="form-control" autoComplete="tel" value={formData.contact_number} onChange={handleChange} required />
                </div>
              </div>

              <div className="authx-actions-row">
                <button type="button" className="btn btn--ghost" onClick={() => navigate('/')}>Cancel</button>
                <button
                  type="submit"
                  className="btn btn--primary btn--lg"
                  disabled={loading}
                  aria-busy={loading || undefined}
                >
                  {loading ? (
                    <>
                      <span className="authx-spinner keep-motion" aria-hidden="true" />
                      Registering…
                    </>
                  ) : (
                    'Register'
                  )}
                </button>
              </div>
            </form>
          </section>
        </main>
      </div>
    </div>
  );
};

export default RegisterDentist;

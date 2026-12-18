import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTheme } from 'next-themes';
import { isAxiosError } from 'axios';
import api, { type ApiErrorBody } from '../lib/api';
import { toast } from 'sonner';
import ThemeToggle from '../components/auth/ThemeToggle';
import AuthBackdrop from '../components/auth/AuthBackdrop';
import { useAuth } from '../context/useAuth';
import '../styles/auth-rework.css';

type UserType = 'patient' | 'dentist' | null;

const Signup: React.FC = () => {
  const navigate = useNavigate();
  const { user, isAuthenticated, isValidating } = useAuth();
  const { resolvedTheme } = useTheme();
  const brandLogo = resolvedTheme === 'dark' ? '/dentalyze/light.png' : '/dentalyze/dark.png';
  const [userType, setUserType] = useState<UserType>(null);
  const [loading, setLoading] = useState(false);
  const [formData, setFormData] = useState({
    username: '',
    email: '',
    password: '',
    full_name: '',
    // Dentist-specific
    location: '',
    contact_number: '',
    // Patient-specific
    date_of_birth: '',
    address: '',
  });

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

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setFormData({
      ...formData,
      [e.target.name]: e.target.value
    });
  };

  const getErrorMessage = (error: unknown, fallback: string) => {
    let msg = fallback;
    const response = isAxiosError<ApiErrorBody>(error) ? error.response : undefined;
    if (response?.data) {
      if (typeof response.data === 'string') {
        msg = `Server Error: ${response.status}`;
      } else if (response.data.detail) {
        msg = response.data.detail;
      } else {
        const errors: string[] = [];
        for (const [key, value] of Object.entries(response.data)) {
          if (typeof value === 'object' && value !== null) {
            for (const [subKey, subValue] of Object.entries(value)) {
              errors.push(`${key} -> ${subKey}: ${subValue}`);
            }
          } else {
            errors.push(`${key}: ${value}`);
          }
        }
        if (errors.length > 0) {
          msg = errors.join(' | ');
        }
      }
    }
    return msg;
  };

  const autoLoginAndRedirect = async (role: 'dentist' | 'patient') => {
    const loginResponse = await api.post('login/', {
      username: formData.username,
      password: formData.password,
    });

    const { access, refresh, user_id, full_name, is_dentist } = loginResponse.data;
    const resolvedRole: 'dentist' | 'patient' = typeof is_dentist === 'boolean'
      ? (is_dentist ? 'dentist' : 'patient')
      : role;
    localStorage.setItem('access_token', access);
    localStorage.setItem('refresh_token', refresh);
    localStorage.setItem('token', access);
    localStorage.setItem('user_id', user_id);
    localStorage.setItem('full_name', full_name);
    localStorage.setItem('user_role', resolvedRole);

    navigate(resolvedRole === 'dentist' ? '/dentist' : '/patient', { replace: true });
  };

  const persistAuthAndRedirect = (
    data: { access?: string; refresh?: string; user_id?: string; full_name?: string; is_dentist?: boolean },
    role: 'dentist' | 'patient'
  ) => {
    if (!data.access || !data.refresh || !data.user_id || !data.full_name) {
      return false;
    }

    const resolvedRole: 'dentist' | 'patient' = typeof data.is_dentist === 'boolean'
      ? (data.is_dentist ? 'dentist' : 'patient')
      : role;

    localStorage.setItem('access_token', data.access);
    localStorage.setItem('refresh_token', data.refresh);
    localStorage.setItem('token', data.access);
    localStorage.setItem('user_id', data.user_id);
    localStorage.setItem('full_name', data.full_name);
    localStorage.setItem('user_role', resolvedRole);
    navigate(resolvedRole === 'dentist' ? '/dentist' : '/patient', { replace: true });
    return true;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    try {
      if (userType === 'dentist') {
        const payload = {
          username: formData.username,
          email: formData.email,
          password: formData.password,
          full_name: formData.full_name,
          location: formData.location,
          contact_number: formData.contact_number
        };

        const registerResponse = await api.post('dentists/register/', payload);

        toast.success('Dentist account created successfully!');
        const loggedIn = persistAuthAndRedirect(registerResponse.data, 'dentist');
        if (!loggedIn) {
          try {
            await autoLoginAndRedirect('dentist');
          } catch (loginError) {
            console.error(loginError);
            toast.warning('Account created, but auto-login failed. Please login manually.');
            navigate('/login', { replace: true });
          }
        }
      } else if (userType === 'patient') {
        const payload = {
          username: formData.username,
          email: formData.email,
          password: formData.password,
          full_name: formData.full_name,
          date_of_birth: formData.date_of_birth,
          contact_number: formData.contact_number,
          address: formData.address
        };

        const registerResponse = await api.post('patients/register/', payload);

        toast.success('Patient account created successfully!');
        const loggedIn = persistAuthAndRedirect(registerResponse.data, 'patient');
        if (!loggedIn) {
          try {
            await autoLoginAndRedirect('patient');
          } catch (loginError) {
            console.error(loginError);
            toast.warning('Account created, but auto-login failed. Please login manually.');
            navigate('/login', { replace: true });
          }
        }
      }
    } catch (error) {
      console.error(error);
      toast.error(getErrorMessage(error, 'Registration failed. Please check your inputs.'));
    } finally {
      setLoading(false);
    }
  };

  const topbar = (
    <header className="authx-topbar">
      <Link to="/" className="authx-brand">
        <span className="authx-brand-logo-shell">
          <img className="authx-brand-logo" src={brandLogo} alt="Dentalyze" width={2000} height={2000} />
        </span>
      </Link>
      <ThemeToggle />
    </header>
  );

  // Step 1: Select user type
  if (!userType) {
    return (
      <div className="authx-page">
        <AuthBackdrop />
        <div className="authx-shell">
          {topbar}

          <main className="authx-main">
            <section className="authx-panel" aria-labelledby="signup-role-title">
              <h1 id="signup-role-title" className="authx-form-title">Choose account type</h1>
              <p className="authx-form-subtitle">Pick the role that matches your workflow.</p>
              <div className="authx-role-grid">
                <button type="button" className="authx-role-btn" onClick={() => setUserType('patient')}>
                  <span className="authx-role-title">Patient account</span>
                  <span className="authx-role-desc">Track visits, upload images, and receive treatment updates.</span>
                </button>
                <button type="button" className="authx-role-btn" onClick={() => setUserType('dentist')}>
                  <span className="authx-role-title">Dentist account</span>
                  <span className="authx-role-desc">Review AI findings, manage cases, and coordinate with patients.</span>
                </button>
              </div>
              <div className="authx-inline-actions">
                <button type="button" className="btn btn--ghost" onClick={() => navigate('/')}>
                  Back to home
                </button>
                <button type="button" onClick={() => navigate('/login')} className="authx-link">
                  Already have an account? Log in
                </button>
              </div>
            </section>

            <section className="authx-statement" aria-labelledby="signup-heading">
              <p className="authx-kicker">Clinical intelligence</p>
              <h2 id="signup-heading" className="authx-heading">Join the platform built for faster dental decisions.</h2>
              <p className="authx-copy">
                Start with a patient or dentist workspace and keep every image, report, and appointment organized from day one.
              </p>
              <ul className="authx-feature-list">
                <li className="authx-feature-item">Guided registration in under 2 minutes</li>
                <li className="authx-feature-item">Secure image and report lifecycle</li>
                <li className="authx-feature-item">Built for collaboration across care teams</li>
              </ul>
            </section>
          </main>
        </div>
      </div>
    );
  }

  // Step 2: Registration form
  const isPatient = userType === 'patient';
  const isDentist = userType === 'dentist';

  return (
    <div className="authx-page">
      <AuthBackdrop />
      <div className="authx-shell">
        {topbar}

        <main className="authx-main">
          <section className="authx-panel" aria-labelledby="signup-form-title">
            <h1 id="signup-form-title" className="authx-form-title">Create your {isPatient ? 'patient' : 'dentist'} profile</h1>
            <p className="authx-form-subtitle">Complete all required fields to continue.</p>

            <form onSubmit={handleSubmit} className="authx-form-grid">
              <div className="authx-row-2">
                <div className="authx-field">
                  <label className="form-label" htmlFor="full_name">Full name</label>
                  <input id="full_name" name="full_name" className="form-control" autoComplete="name" value={formData.full_name} onChange={handleChange} required />
                </div>
                <div className="authx-field">
                  <label className="form-label" htmlFor="username">Username</label>
                  <input id="username" name="username" className="form-control" autoComplete="username" value={formData.username} onChange={handleChange} required />
                </div>
              </div>

              <div className="authx-row-2">
                <div className="authx-field">
                  <label className="form-label" htmlFor="email">Email</label>
                  <input id="email" name="email" type="email" className="form-control" autoComplete="email" value={formData.email} onChange={handleChange} required />
                </div>
                <div className="authx-field">
                  <label className="form-label" htmlFor="password">Password</label>
                  <input id="password" name="password" type="password" className="form-control" autoComplete="new-password" value={formData.password} onChange={handleChange} required />
                </div>
              </div>

              {isPatient && (
                <>
                  <div className="authx-row-2">
                    <div className="authx-field">
                      <label className="form-label" htmlFor="date_of_birth">Date of birth</label>
                      <input
                        id="date_of_birth"
                        name="date_of_birth"
                        type="date"
                        className="form-control"
                        autoComplete="bday"
                        value={formData.date_of_birth}
                        onChange={handleChange}
                        required
                      />
                    </div>
                    <div className="authx-field">
                      <label className="form-label" htmlFor="contact_number_patient">Contact number</label>
                      <input
                        id="contact_number_patient"
                        name="contact_number"
                        type="tel"
                        className="form-control"
                        autoComplete="tel"
                        value={formData.contact_number}
                        onChange={handleChange}
                        required
                      />
                    </div>
                  </div>
                  <div className="authx-field">
                    <label className="form-label" htmlFor="address">Address</label>
                    <input id="address" name="address" className="form-control" autoComplete="street-address" value={formData.address} onChange={handleChange} required />
                  </div>
                </>
              )}

              {isDentist && (
                <div className="authx-row-2">
                  <div className="authx-field">
                    <label className="form-label" htmlFor="location">Clinic location</label>
                    <input id="location" name="location" className="form-control" value={formData.location} onChange={handleChange} required />
                  </div>
                  <div className="authx-field">
                    <label className="form-label" htmlFor="contact_number_dentist">Contact number</label>
                    <input
                      id="contact_number_dentist"
                      name="contact_number"
                      type="tel"
                      className="form-control"
                      autoComplete="tel"
                      value={formData.contact_number}
                      onChange={handleChange}
                      required
                    />
                  </div>
                </div>
              )}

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
                      Creating account…
                    </>
                  ) : (
                    'Create account'
                  )}
                </button>
                <div className="authx-inline-actions">
                  <button type="button" className="btn btn--ghost" onClick={() => setUserType(null)}>
                    Change role
                  </button>
                  <button type="button" onClick={() => navigate('/login')} className="authx-link">
                    Already have an account? Log in
                  </button>
                </div>
              </div>
            </form>
          </section>

          <section className="authx-statement" aria-labelledby="signup-step-heading">
            <p className="authx-kicker">Clinical intelligence</p>
            <h2 id="signup-step-heading" className="authx-heading">Register as {isPatient ? 'patient' : 'dentist'}.</h2>
            <p className="authx-copy">
              {isPatient
                ? 'Set up your account to upload scans, schedule appointments, and follow treatment updates.'
                : 'Set up your professional profile to review AI insights and manage active patient cases.'}
            </p>
            <ul className="authx-feature-list">
              <li className="authx-feature-item">Encrypted records and role-based access</li>
              <li className="authx-feature-item">Instant dashboard access after signup</li>
              <li className="authx-feature-item">Built to scale from solo clinics to teams</li>
            </ul>
          </section>
        </main>
      </div>
    </div>
  );
};

export default Signup;

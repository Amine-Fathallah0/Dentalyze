import { useState, useEffect, useCallback, useRef } from 'react';
import DashboardLayout from '../components/layout/DashboardLayout';
import { useAuth } from '../context/useAuth';
import { ConfirmDialog, Icon } from '../components/ui';
import {
  fetchAdminStats,
  fetchAdminDentists,
  fetchAdminPatients,
  verifyDentist,
  rejectDentist,
  suspendDentist,
  errorDetail,
  type AdminStatsDto,
  type AdminDentistDto,
  type AdminPatientDto,
} from '../lib/backendApi';

const AdminDashboard = () => {
  const { user } = useAuth();
  const [activeView, setActiveView] = useState('admin-dashboard');
  const [searchTerm, setSearchTerm] = useState('');
  const feedbackTimer = useRef<number | undefined>(undefined);
  const [actionFeedback, setActionFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const [stats, setStats] = useState<AdminStatsDto | null>(null);
  const [dentists, setDentists] = useState<AdminDentistDto[]>([]);
  const [patients, setPatients] = useState<AdminPatientDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [confirming, setConfirming] = useState<{ action: 'reject' | 'suspend'; dentist: AdminDentistDto } | null>(null);
  const [deciding, setDeciding] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [s, d, p] = await Promise.all([
        fetchAdminStats(),
        fetchAdminDentists(),
        fetchAdminPatients(),
      ]);
      setStats(s);
      setDentists(d);
      setPatients(p);
    } catch {
      showFeedback('error', 'Failed to load data. Check your connection.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadData(); }, [loadData]);

  const showFeedback = (type: 'success' | 'error', message: string) => {
    // Restart the countdown, so an earlier message cannot clear this one early.
    window.clearTimeout(feedbackTimer.current);
    setActionFeedback({ type, message });
    feedbackTimer.current = window.setTimeout(() => setActionFeedback(null), 4000);
  };

  const handleVerifyDentist = async (dentist: AdminDentistDto) => {
    try {
      await verifyDentist(dentist.id);
      showFeedback('success', `${dentist.full_name} is verified and can take new patients.`);
      await loadData();
    } catch (error) {
      showFeedback('error', errorDetail(error, `Could not verify ${dentist.full_name}. Try again.`));
    }
  };

  const handleConfirmDecision = async () => {
    if (!confirming) return;
    const { action, dentist } = confirming;
    setDeciding(true);
    try {
      await (action === 'reject' ? rejectDentist : suspendDentist)(dentist.id);
      showFeedback('success', `${dentist.full_name} is ${action === 'reject' ? 'rejected' : 'suspended'}.`);
      await loadData();
    } catch (error) {
      showFeedback('error', errorDetail(error, `Could not ${action} ${dentist.full_name}. Try again.`));
    } finally {
      setDeciding(false);
      setConfirming(null);
    }
  };

  const pendingDentists = dentists.filter(d => d.verification_status === 'pending');
  const verifiedDentists = dentists.filter(d => d.verification_status === 'verified');
  const closedDentists = dentists.filter(d => d.verification_status === 'rejected' || d.verification_status === 'suspended');

  const filteredPatients = patients.filter(p =>
    p.full_name.toLowerCase().includes(searchTerm.toLowerCase()) ||
    p.email.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const filteredVerifiedDentists = verifiedDentists.filter(d =>
    d.full_name.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const initials = (name: string) => name.split(' ').filter(Boolean).map(n => n[0]).join('').slice(0, 2).toUpperCase();
  const verifiedShare = stats && stats.total_dentists > 0 ? Math.round((stats.verified_dentists / stats.total_dentists) * 100) : 0;

  const renderContent = () => {
    if (loading) {
      return <p className="ws-row__meta" role="status">Loading the console…</p>;
    }

    const feedback = actionFeedback && (
      <p className={`ws-alert${actionFeedback.type === 'success' ? ' ws-alert--ok' : ''}`} role={actionFeedback.type === 'success' ? 'status' : 'alert'}>
        {actionFeedback.message}
      </p>
    );

    switch (activeView) {
      // ============== OVERVIEW ==============
      case 'admin-dashboard':
        return (
          <>
            <header className="ws-head">
              <div className="ws-head__text">
                <p className="ws-kicker">Administration</p>
                <h1 className="ws-title">System overview</h1>
                <p className="ws-lede">
                  <strong>{stats?.total_dentists ?? 0}</strong> dentists and <strong>{stats?.total_patients ?? 0}</strong> patients on Dentalyze
                </p>
              </div>
              <div className="ws-head__actions">
                <button className="btn btn--outline" onClick={() => void loadData()}>
                  <Icon name="refresh" size={16} /> Refresh
                </button>
              </div>
            </header>

            {feedback}

            <ul className="ws-stats" aria-label="System figures">
              <li className="ws-stat">
                <span className="ws-stat__label">Dentists</span>
                <span className="ws-stat__value">{stats?.total_dentists ?? 0}</span>
                <span className="ws-stat__note">{stats?.verified_dentists ?? 0} verified</span>
              </li>
              <li className="ws-stat ws-stat--cyan">
                <span className="ws-stat__label">Patients</span>
                <span className="ws-stat__value">{stats?.total_patients ?? 0}</span>
                <span className="ws-stat__note">{stats?.total_appointments ?? 0} appointments</span>
              </li>
              <li className="ws-stat ws-stat--coral">
                <span className="ws-stat__label">AI analyses</span>
                <span className="ws-stat__value">{stats?.total_ai_jobs ?? 0}</span>
                <span className="ws-stat__note">Scans read so far</span>
              </li>
              <li className="ws-stat ws-stat--amber">
                <span className="ws-stat__label">Awaiting verification</span>
                <span className="ws-stat__value">{stats?.pending_dentists ?? 0}</span>
                <span className="ws-stat__note">Dentists to review</span>
              </li>
            </ul>

            {pendingDentists.length > 0 && (
              <div className="ws-banner">
                <div>
                  <p className="ws-banner__kicker">Needs you</p>
                  <p className="ws-banner__title">
                    {pendingDentists.length} {pendingDentists.length === 1 ? 'dentist is' : 'dentists are'} waiting for verification
                  </p>
                  <p className="ws-banner__copy">Until then, patients cannot connect with their code.</p>
                </div>
                <button className="btn btn--outline btn--sm" onClick={() => setActiveView('admin-dentists')}>Review</button>
              </div>
            )}

            <div className="ws-split">
              <section className="card" aria-labelledby="adm-pending-title">
                <div className="card-header">
                  <h2 className="card-title" id="adm-pending-title">Pending verifications</h2>
                </div>
                {pendingDentists.length > 0 ? (
                  <ul className="ws-list">
                    {pendingDentists.slice(0, 5).map(d => (
                      <li className="ws-row" key={d.id}>
                        <span className="ws-avatar ws-avatar--amber" aria-hidden="true">{initials(d.full_name)}</span>
                        <div className="ws-row__body">
                          <div className="ws-row__title">{d.full_name}</div>
                          <div className="ws-row__meta">{d.location || 'No location given'} · {d.email}</div>
                        </div>
                        <button className="btn btn--success btn--sm" onClick={() => void handleVerifyDentist(d)}>
                          <Icon name="check-circle" size={16} /> Verify
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="ws-empty ws-empty--inline">
                    <p className="ws-empty__copy">No one is waiting. New dentists appear here after they register.</p>
                  </div>
                )}
              </section>

              <section className="card" aria-labelledby="adm-actions-title">
                <div className="card-header">
                  <h2 className="card-title" id="adm-actions-title">Quick actions</h2>
                </div>
                <div className="ws-actions">
                  <button className="ws-action" onClick={() => setActiveView('admin-dentists')}>
                    <span className="ws-chip"><Icon name="shield" /></span> Dentists
                  </button>
                  <button className="ws-action ws-action--cyan" onClick={() => setActiveView('admin-patients')}>
                    <span className="ws-chip"><Icon name="users" /></span> Patients
                  </button>
                  <button className="ws-action ws-action--amber" onClick={() => setActiveView('admin-system')}>
                    <span className="ws-chip"><Icon name="bar-chart" /></span> System
                  </button>
                  <button className="ws-action ws-action--coral" onClick={() => void loadData()}>
                    <span className="ws-chip"><Icon name="refresh" /></span> Refresh data
                  </button>
                </div>
              </section>
            </div>
          </>
        );

      // ============== DENTIST MANAGEMENT ==============
      case 'admin-dentists':
        return (
          <>
            <header className="ws-head">
              <div className="ws-head__text">
                <p className="ws-kicker">Administration</p>
                <h1 className="ws-title">Dentists</h1>
                <p className="ws-lede">
                  <strong>{verifiedDentists.length}</strong> verified · <strong>{pendingDentists.length}</strong> waiting for you
                </p>
              </div>
            </header>

            {feedback}

            {pendingDentists.length > 0 && (
              <section className="ws-section" aria-labelledby="adm-wait-title">
                <h2 className="adm-section-title" id="adm-wait-title">Waiting for verification</h2>
                <ul className="adm-pending">
                  {pendingDentists.map(dentist => (
                    <li className="card adm-pending__card" key={dentist.id}>
                      <div className="ws-row adm-pending__who">
                        <span className="ws-avatar ws-avatar--lg ws-avatar--amber" aria-hidden="true">{initials(dentist.full_name)}</span>
                        <div className="ws-row__body">
                          <div className="ws-row__title">{dentist.full_name}</div>
                          <div className="ws-row__meta">{dentist.email}</div>
                        </div>
                        <span className="status-badge pending">Pending</span>
                      </div>
                      <dl className="adm-facts">
                        <div><dt>Location</dt><dd>{dentist.location || '—'}</dd></div>
                        <div><dt>Phone</dt><dd>{dentist.contact_number || '—'}</dd></div>
                        <div><dt>Code</dt><dd className="adm-code">{dentist.dentist_code}</dd></div>
                      </dl>
                      <div className="adm-pending__actions">
                        <button className="btn btn--success" onClick={() => void handleVerifyDentist(dentist)}>
                          <Icon name="check-circle" size={16} /> Verify and approve
                        </button>
                        <button className="btn btn--danger-outline" onClick={() => setConfirming({ action: 'reject', dentist })}>
                          <Icon name="x-circle" size={16} /> Reject
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section className="card" aria-labelledby="adm-verified-title">
              <div className="card-header">
                <h2 className="card-title" id="adm-verified-title">Verified dentists</h2>
                <label className="adm-search">
                  <span className="sr-only">Search dentists</span>
                  <Icon name="search" size={16} />
                  <input
                    type="search"
                    className="form-input"
                    placeholder="Search by name"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                  />
                </label>
              </div>

              {filteredVerifiedDentists.length > 0 ? (
                <div className="ws-table-wrap">
                  <table className="ws-table">
                    <thead>
                      <tr>
                        <th scope="col">Dentist</th>
                        <th scope="col">Location</th>
                        <th scope="col">Code</th>
                        <th scope="col" className="ws-table__num">Patients</th>
                        <th scope="col"><span className="sr-only">Actions</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredVerifiedDentists.map(dentist => (
                        <tr key={dentist.id}>
                          <td>
                            <div className="ws-table__who">
                              <span className="ws-avatar" aria-hidden="true">{initials(dentist.full_name)}</span>
                              <div>
                                <div className="ws-row__title">{dentist.full_name}</div>
                                <div className="ws-row__meta">{dentist.email}</div>
                              </div>
                            </div>
                          </td>
                          <td>{dentist.location || '—'}</td>
                          <td><span className="adm-code">{dentist.dentist_code}</span></td>
                          <td className="ws-table__num">{dentist.patient_count}</td>
                          <td>
                            <div className="ws-table__actions">
                              <a className="btn btn--ghost btn--sm" href={`mailto:${dentist.email}`}>
                                <Icon name="mail" size={16} /> Email
                              </a>
                              <button className="btn btn--danger-outline btn--sm" onClick={() => setConfirming({ action: 'suspend', dentist })}>
                                <Icon name="ban" size={16} /> Suspend
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="ws-empty ws-empty--inline">
                  <p className="ws-empty__copy">{searchTerm ? 'No verified dentist matches that name.' : 'No verified dentists yet.'}</p>
                </div>
              )}
            </section>

            {closedDentists.length > 0 && (
              <section className="card ws-section" aria-labelledby="adm-closed-title">
                <div className="card-header">
                  <h2 className="card-title" id="adm-closed-title">Rejected and suspended</h2>
                </div>
                <ul className="ws-list">
                  {closedDentists.map(dentist => (
                    <li className="ws-row" key={dentist.id}>
                      <span className="ws-avatar" aria-hidden="true">{initials(dentist.full_name)}</span>
                      <div className="ws-row__body">
                        <div className="ws-row__title">{dentist.full_name}</div>
                        <div className="ws-row__meta">{dentist.email}</div>
                      </div>
                      <span className="status-badge status--error">{dentist.verification_status === 'rejected' ? 'Rejected' : 'Suspended'}</span>
                      <button className="btn btn--success btn--sm" onClick={() => void handleVerifyDentist(dentist)}>
                        <Icon name="check-circle" size={16} /> Verify
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        );

      // ============== PATIENT REGISTRY ==============
      case 'admin-patients':
        return (
          <>
            <header className="ws-head">
              <div className="ws-head__text">
                <p className="ws-kicker">Administration</p>
                <h1 className="ws-title">Patients</h1>
                <p className="ws-lede"><strong>{patients.length}</strong> registered</p>
              </div>
            </header>

            <section className="card" aria-labelledby="adm-patients-title">
              <div className="card-header">
                <h2 className="card-title" id="adm-patients-title">Patient registry</h2>
                <label className="adm-search">
                  <span className="sr-only">Search patients</span>
                  <Icon name="search" size={16} />
                  <input
                    type="search"
                    className="form-input"
                    placeholder="Search by name or email"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                  />
                </label>
              </div>

              {filteredPatients.length > 0 ? (
                <div className="ws-table-wrap">
                  <table className="ws-table">
                    <thead>
                      <tr>
                        <th scope="col">Patient</th>
                        <th scope="col">Phone</th>
                        <th scope="col">Born</th>
                        <th scope="col" className="ws-table__num">Appointments</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredPatients.map(patient => (
                        <tr key={patient.id}>
                          <td>
                            <div className="ws-table__who">
                              <span className="ws-avatar ws-avatar--cyan" aria-hidden="true">{initials(patient.full_name)}</span>
                              <div>
                                <div className="ws-row__title">{patient.full_name}</div>
                                <div className="ws-row__meta">{patient.email}</div>
                              </div>
                            </div>
                          </td>
                          <td>{patient.contact_number || '—'}</td>
                          <td>{patient.date_of_birth || '—'}</td>
                          <td className="ws-table__num">{patient.appointment_count}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="ws-empty ws-empty--inline">
                  <p className="ws-empty__copy">{searchTerm ? 'No patient matches that search.' : 'No patients have registered yet.'}</p>
                </div>
              )}
            </section>
          </>
        );

      // ============== SYSTEM INFO ==============
      case 'admin-system':
        return (
          <>
            <header className="ws-head">
              <div className="ws-head__text">
                <p className="ws-kicker">Administration</p>
                <h1 className="ws-title">System</h1>
                <p className="ws-lede">Totals across every account, since launch.</p>
              </div>
            </header>

            <ul className="ws-stats" aria-label="System totals">
              <li className="ws-stat">
                <span className="ws-stat__label">Users</span>
                <span className="ws-stat__value">{(stats?.total_dentists ?? 0) + (stats?.total_patients ?? 0)}</span>
                <span className="ws-stat__note">Dentists and patients</span>
              </li>
              <li className="ws-stat ws-stat--amber">
                <span className="ws-stat__label">Appointments</span>
                <span className="ws-stat__value">{stats?.total_appointments ?? 0}</span>
                <span className="ws-stat__note">All time</span>
              </li>
              <li className="ws-stat ws-stat--coral">
                <span className="ws-stat__label">AI analyses</span>
                <span className="ws-stat__value">{stats?.total_ai_jobs ?? 0}</span>
                <span className="ws-stat__note">Scan jobs</span>
              </li>
              <li className="ws-stat ws-stat--cyan">
                <span className="ws-stat__label">Verified dentists</span>
                <span className="ws-stat__value">{stats?.verified_dentists ?? 0}</span>
                <span className="ws-stat__note">of {stats?.total_dentists ?? 0} registered</span>
              </li>
            </ul>

            <section className="card adm-meter" aria-labelledby="adm-meter-title">
              <div className="card-header">
                <h2 className="card-title" id="adm-meter-title">Dentist verification</h2>
                <span className="ws-row__meta">{verifiedShare}% verified</span>
              </div>
              <div
                className="upload-progress adm-meter__track"
                role="meter"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={verifiedShare}
                aria-label="Share of dentists verified"
              >
                <div className="upload-progress__bar" style={{ width: `${verifiedShare}%` }} />
              </div>
              <p className="ws-row__meta">
                {stats?.verified_dentists ?? 0} verified, {stats?.pending_dentists ?? 0} waiting for review.
              </p>
            </section>
          </>
        );

      default:
        return <p>View not found</p>;
    }
  };

  return (
    <DashboardLayout
      role="admin"
      userName={user?.name ?? 'Admin'}
      activeView={activeView}
      onViewChange={setActiveView}
    >
      {renderContent()}

      {confirming && (
        <ConfirmDialog
          title={confirming.action === 'reject' ? `Reject ${confirming.dentist.full_name}?` : `Suspend ${confirming.dentist.full_name}?`}
          confirmLabel={confirming.action === 'reject' ? 'Reject' : 'Suspend'}
          busy={deciding}
          onConfirm={() => void handleConfirmDecision()}
          onCancel={() => setConfirming(null)}
        >
          {confirming.action === 'reject' ? (
            <p>They can still sign in, but patients won't be able to connect with their code.</p>
          ) : (
            <p>
              They won't be able to take new patients.
              {confirming.dentist.patient_count > 0 &&
                ` Their ${confirming.dentist.patient_count === 1 ? 'current patient stays' : `${confirming.dentist.patient_count} current patients stay`} connected.`}
            </p>
          )}
          <p>You can verify them again later.</p>
        </ConfirmDialog>
      )}
    </DashboardLayout>
  );
};

export default AdminDashboard;

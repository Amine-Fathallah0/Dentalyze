import { useState, useEffect, useRef, type ReactNode } from 'react';
import { useTheme } from 'next-themes';
import { useNavigate } from 'react-router-dom';
import NotificationCenter from '../notifications/NotificationCenter';
import ReminderCenter, { type ReminderEntry } from '../notifications/ReminderCenter';
import api from '../../lib/api';
import ThemeToggle from '../auth/ThemeToggle';
import { useAuth } from '../../context/AuthContext';
import type { NotificationDto } from '../../lib/backendApi';

interface DashboardLayoutProps {
  role: 'patient' | 'dentist' | 'admin';
  userName?: string;
  userId?: string;
  children: ReactNode;
  activeView: string;
  onViewChange: (view: string) => void;
  reminderItems?: ReminderEntry[];
  badges?: Record<string, number>;
  onProfileClick?: () => void;
  onNotification?: (notification: NotificationDto) => void;
}

// Below 60rem the sidebar is a drawer opened from the top bar. From 75rem it
// starts with its labels; in between it starts as the icon rail.
const NARROW_QUERY = '(max-width: 59.99rem)';
const WIDE_QUERY = '(min-width: 75rem)';
const mediaMatches = (query: string) => typeof window !== 'undefined' && window.matchMedia(query).matches;

const DashboardLayout = ({
  role,
  userName = 'User',
  userId = '',
  children,
  activeView,
  onViewChange,
  reminderItems = [],
  badges = {},
  onProfileClick,
  onNotification,
}: DashboardLayoutProps) => {
  const navigate = useNavigate();
  const { logout } = useAuth();
  const { resolvedTheme } = useTheme();
  const brandLogo = resolvedTheme === 'dark' ? '/dentalyze/light.png' : '/dentalyze/dark.png';
  const brandLogoCollapsed = resolvedTheme === 'dark' ? '/dentalyze/light1.png' : '/dentalyze/dark1.png';
  const [sidebarOpen, setSidebarOpen] = useState(() => mediaMatches(WIDE_QUERY));
  const [isNarrow, setIsNarrow] = useState(() => mediaMatches(NARROW_QUERY));
  const sidebarRef = useRef<HTMLElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const drawerWasOpen = useRef(false);
  const [lastView, setLastView] = useState(activeView);

  // Any change of view, from the sidebar or a notification, closes the drawer.
  if (lastView !== activeView) {
    setLastView(activeView);
    if (isNarrow) setSidebarOpen(false);
  }

  useEffect(() => {
    const lockState = { dashboardLock: true };

    // Create a history barrier so browser Back does not leave the dashboard route.
    window.history.pushState(lockState, '', window.location.href);

    const handlePopState = () => {
      window.history.pushState(lockState, '', window.location.href);
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  // Crossing the drawer breakpoint resets the sidebar to that width's default.
  useEffect(() => {
    const query = window.matchMedia(NARROW_QUERY);
    const handleChange = (event: MediaQueryListEvent) => {
      setIsNarrow(event.matches);
      setSidebarOpen(event.matches ? false : mediaMatches(WIDE_QUERY));
    };
    query.addEventListener('change', handleChange);
    return () => query.removeEventListener('change', handleChange);
  }, []);

  // The open drawer takes focus and closes on Escape; closing it returns focus
  // to the menu button.
  useEffect(() => {
    if (!isNarrow) {
      drawerWasOpen.current = false;
      return;
    }
    if (sidebarOpen) {
      sidebarRef.current?.querySelector<HTMLElement>('.sidebar-link')?.focus();
    } else if (drawerWasOpen.current) {
      menuButtonRef.current?.focus();
    }
    drawerWasOpen.current = sidebarOpen;
    if (!sidebarOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSidebarOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isNarrow, sidebarOpen]);

  const handleLogout = async () => {
    const refresh = localStorage.getItem('refresh_token');
    logout();
    navigate('/login', { replace: true });

    if (!refresh) {
      return;
    }

    try {
      await api.post('logout/', { refresh });
    } catch (error) {
      console.error('Logout API failed after local logout:', error);
    }
  };

  const getRoleLabel = () => {
    switch (role) {
      case 'patient':
        return 'Patient';
      case 'dentist':
        return 'Dentist';
      case 'admin':
        return 'Administrator';
      default:
        return 'User';
    }
  };

  const getSidebarItems = () => {
    switch (role) {
      case 'patient':
        return [
          { id: 'patient-dashboard', label: 'Dashboard', icon: 'M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z' },
          { id: 'patient-appointments', label: 'Appointments', icon: 'M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z' },
          { id: 'patient-results', label: 'Records', icon: 'M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z' },
          { id: 'patient-messages', label: 'Chat', icon: 'M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z' },
          { id: 'patient-history', label: 'Calendar', icon: 'M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z' }
        ];
      case 'dentist':
        return [
          { id: 'dentist-dashboard', label: 'Dashboard', icon: 'M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z', badge: undefined },
          { id: 'dentist-patients', label: 'Patients', icon: 'M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z', badge: undefined },
          { id: 'dentist-appointments', label: 'Appointments', icon: 'M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z', badge: undefined },
          { id: 'dentist-messages', label: 'Messages', icon: 'M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z', badge: undefined },
          { id: 'dentist-charting', label: 'Clinical Chart', icon: 'M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z', badge: undefined },
          { id: 'dentist-treatment', label: 'Treatment Plans', icon: 'M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01', badge: undefined },
          { id: 'dentist-upload', label: 'New Analysis', icon: 'M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12', badge: undefined },
        ];
      case 'admin':
        return [
          { id: 'admin-dashboard', label: 'Dashboard', icon: 'M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z' },
          { id: 'admin-analytics', label: 'Analytics', icon: 'M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z' },
          { id: 'admin-dentists', label: 'Manage Dentists', icon: 'M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z' },
          { id: 'admin-patients', label: 'All Patients', icon: 'M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z' },
          { id: 'admin-system', label: 'System Settings', icon: 'M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z M15 12a3 3 0 11-6 0 3 3 0 016 0z' }
        ];
      default:
        return [];
    }
  };

  // In the drawer the labels always show; on wide screens they follow the toggle.
  const showLabels = sidebarOpen || isNarrow;
  const drawerOpen = isNarrow && sidebarOpen;
  const toggleLabel = isNarrow ? 'Close menu' : sidebarOpen ? 'Collapse' : 'Expand';

  const profileContent = (
    <>
      <span className="dashboard-topbar__avatar" aria-hidden="true">
        {userName.charAt(0).toUpperCase()}
      </span>
      <span className="dashboard-topbar__info">
        <span className="dashboard-topbar__name">{userName}</span>
        <span className="dashboard-topbar__role">{getRoleLabel()}</span>
      </span>
    </>
  );

  return (
    <div className={`main-app${sidebarOpen ? ' main-app--open' : ''}`}>
      <aside
        ref={sidebarRef}
        className={`sidebar${sidebarOpen ? ' sidebar--open' : ''}`}
        id="sidebar"
        aria-label="Main navigation"
        inert={isNarrow && !sidebarOpen ? true : undefined}
      >
        <div className="sidebar-header">
          {showLabels ? (
            <span className="sidebar-brand__logo-shell">
              <img className="sidebar-brand__logo" src={brandLogo} alt="Dentalyze" width={2000} height={2000} />
            </span>
          ) : (
            <img className="sidebar-brand__mark" src={brandLogoCollapsed} alt="Dentalyze" width={2000} height={2000} />
          )}
        </div>

        <nav className="sidebar-nav" aria-label="Sections">
          <ul className="sidebar-nav__list">
            {getSidebarItems().map(item => {
              const isActive = activeView === item.id;
              const count = badges[item.id] ?? 0;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    className={`sidebar-link${isActive ? ' active' : ''}`}
                    aria-current={isActive ? 'page' : undefined}
                    title={showLabels ? undefined : item.label}
                    onClick={(e) => {
                      e.preventDefault();
                      onViewChange(item.id);
                    }}
                  >
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
                      <path d={item.icon}/>
                    </svg>
                    <span className="sidebar-link__label">{item.label}</span>
                    {count > 0 && (
                      <span className="sidebar-badge">{count}</span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="sidebar-footer">
          <button
            type="button"
            className="sidebar-link sidebar-toggle-btn"
            onClick={() => setSidebarOpen(o => !o)}
            aria-label={isNarrow ? 'Close menu' : sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
            aria-expanded={sidebarOpen}
            title={showLabels ? undefined : 'Expand sidebar'}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
              {sidebarOpen ? <polyline points="15 18 9 12 15 6"/> : <polyline points="9 18 15 12 9 6"/>}
            </svg>
            <span className="sidebar-link__label">{toggleLabel}</span>
          </button>
          <button
            type="button"
            className="sidebar-link sidebar-logout"
            onClick={handleLogout}
            title={showLabels ? undefined : 'Log out'}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>
            </svg>
            <span className="sidebar-link__label">Log out</span>
          </button>
        </div>
      </aside>

      {drawerOpen && (
        <div className="sidebar-scrim" aria-hidden="true" onClick={() => setSidebarOpen(false)} />
      )}

      <main className="main-content" id="main-content" inert={drawerOpen ? true : undefined}>
        <header className="dashboard-topbar">
          <button
            ref={menuButtonRef}
            type="button"
            className="dashboard-topbar__menu"
            onClick={() => setSidebarOpen(true)}
            aria-label="Open menu"
            aria-expanded={drawerOpen}
            aria-controls="sidebar"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" focusable="false">
              <path d="M4 6h16M4 12h16M4 18h16"/>
            </svg>
          </button>

          <div className="dashboard-topbar__search" role="search">
            <svg className="dashboard-topbar__search-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
              <circle cx="11" cy="11" r="8"/>
              <line x1="21" y1="21" x2="16.65" y2="16.65"/>
            </svg>
            <input
              className="dashboard-topbar__search-input"
              type="search"
              placeholder="Search records, appointments…"
              aria-label="Search"
            />
          </div>

          <div className="dashboard-topbar__right">
            {userId && (
              <div className="topbar-alerts">
                <NotificationCenter
                  userId={userId}
                  userRole={role}
                  onNavigate={onViewChange}
                  onNotification={onNotification}
                />
                {role === 'patient' && (
                  <ReminderCenter reminders={reminderItems} onNavigate={onViewChange} />
                )}
              </div>
            )}
            <ThemeToggle />
            {onProfileClick ? (
              <button
                type="button"
                className="dashboard-topbar__profile dashboard-topbar__profile--clickable"
                onClick={onProfileClick}
              >
                <span className="visually-hidden">Open profile: </span>
                {profileContent}
              </button>
            ) : (
              <div className="dashboard-topbar__profile">{profileContent}</div>
            )}
          </div>
        </header>

        {/* Scrollable Body */}
        <div className="dashboard-body">
          {children}
        </div>
      </main>
    </div>
  );
};

export default DashboardLayout;

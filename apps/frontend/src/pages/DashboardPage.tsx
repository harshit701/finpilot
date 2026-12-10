import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { LogoMark } from '../components/Logo';

export function DashboardPage() {
  const { user } = useAuth();

  return (
    <>
      <header className="hero" style={{ paddingBottom: 96 }}>
        <div className="hero-bar">
          <span className="logo">
            <LogoMark size={30} reversed />
            FinPilot
          </span>
          <Link to="/settings" className="icon-btn" aria-label="Settings">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="3" />
              <path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1" />
            </svg>
          </Link>
        </div>
        <div className="num" style={{ fontSize: 30, margin: '26px 0 6px' }}>
          Let’s get started
        </div>
        <p style={{ color: '#dce2f0', lineHeight: 1.5 }}>
          {user?.firstName ? `Welcome, ${user.firstName}. ` : ''}Add what you spend and earn, and FinPilot shows you
          where you stand.
        </p>
      </header>
      <div className="stack">
        <div className="card" style={{ textAlign: 'center', padding: '28px 20px' }}>
          <b className="num" style={{ fontSize: 20, display: 'block', marginBottom: 6 }}>
            Nothing here yet
          </b>
          <p className="muted" style={{ lineHeight: 1.5 }}>
            Adding entries arrives in an upcoming release. The dashboard will appear here.
          </p>
        </div>
      </div>
    </>
  );
}

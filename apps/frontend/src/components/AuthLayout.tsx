import type { ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import { LogoMark } from './Logo';

interface AuthLayoutProps {
  /** Show the Log in / Sign up switcher above the form. */
  tabs?: boolean;
  children: ReactNode;
}

export function AuthLayout({ tabs = false, children }: AuthLayoutProps) {
  return (
    <div>
      <header className="hero" style={{ paddingBottom: 96 }}>
        <div className="hero-brand">
          <LogoMark size={64} reversed />
          <div className="num wordmark">FinPilot</div>
          <div className="tagline">See it. Decide for yourself.</div>
        </div>
      </header>
      <main className="stack">
        <div className="card">
          {tabs && (
            <div className="seg" role="group" aria-label="Account">
              <NavLink to="/login" replace>
                Log in
              </NavLink>
              <NavLink to="/register" replace>
                Sign up
              </NavLink>
            </div>
          )}
          {children}
        </div>
      </main>
    </div>
  );
}

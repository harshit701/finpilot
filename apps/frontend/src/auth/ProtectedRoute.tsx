import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from './AuthContext';
import { ConsentGate } from '../privacy/ConsentGate';

export function ProtectedRoute() {
  const { status } = useAuth();

  if (status === 'loading') return <p className="page-status">Loading…</p>;
  if (status === 'unauthenticated') return <Navigate to="/login" replace />;

  return (
    <ConsentGate>
      <Outlet />
    </ConsentGate>
  );
}

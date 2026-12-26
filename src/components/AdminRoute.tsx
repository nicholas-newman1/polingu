import { Navigate, Outlet } from 'react-router-dom';
import { useAuthContext } from '../contexts/AuthContext';
import { PageLoading } from './PageLoading';

/** The parent route of the admin pages, which sends everyone else to the dashboard. */
export function AdminRoute() {
  const { isAdmin, checkingAdmin } = useAuthContext();

  if (checkingAdmin) return <PageLoading />;
  return isAdmin ? <Outlet /> : <Navigate to="/dashboard" replace />;
}

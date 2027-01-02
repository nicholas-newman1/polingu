import { Navigate, Outlet } from 'react-router-dom';
import { Alert, Box } from '@mui/material';
import { useAuthContext } from '../contexts/AuthContext';
import { useIsOnline } from '../hooks/useIsOnline';
import { PageLoading } from './PageLoading';

/**
 * The parent route of the admin pages, which sends everyone else to the dashboard. Everything on
 * them is saved straight to the server, so they are greyed out while there is no connection. They
 * stay mounted, which keeps any unsaved drafts.
 */
export function AdminRoute() {
  const { isAdmin, checkingAdmin } = useAuthContext();
  const isOnline = useIsOnline();

  if (checkingAdmin) return <PageLoading />;
  if (!isAdmin) return <Navigate to="/dashboard" replace />;
  return (
    <>
      {!isOnline && (
        <Alert severity="info" sx={{ mb: 2 }}>
          You&apos;re offline. Admin tools need a connection.
        </Alert>
      )}
      <Box inert={!isOnline} sx={isOnline ? { display: 'contents' } : { opacity: 0.5 }}>
        <Outlet />
      </Box>
    </>
  );
}

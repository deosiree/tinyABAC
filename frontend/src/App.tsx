import { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { RequireCap } from './components/RequireCap';
import { AdminLayout } from './layouts/AdminLayout';
import { DashboardPage } from './pages/DashboardPage';
import { DocumentsPage } from './pages/DocumentsPage';
import { LoginPage } from './pages/LoginPage';
import { PoliciesPage } from './pages/PoliciesPage';
import { SimulatorPage } from './pages/SimulatorPage';
import { UsersPage } from './pages/UsersPage';
import { useAuthStore } from './stores/auth';

export function App() {
  const { user, ready, bootstrap } = useAuthStore();

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  if (!ready) {
    return <div style={{ padding: 24 }}>加载中...</div>;
  }

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={user ? <Navigate to="/dashboard" replace /> : <LoginPage />} />
        <Route path="/" element={user ? <AdminLayout /> : <Navigate to="/login" replace />}>
          <Route index element={<Navigate to="/dashboard" replace />} />
          <Route path="dashboard" element={<DashboardPage />} />
          <Route path="documents" element={<DocumentsPage />} />
          <Route
            path="policies"
            element={
              <RequireCap cap="policy:read">
                <PoliciesPage />
              </RequireCap>
            }
          />
          <Route
            path="simulator"
            element={
              <RequireCap cap="simulator:use">
                <SimulatorPage />
              </RequireCap>
            }
          />
          <Route
            path="users"
            element={
              <RequireCap cap="user:read">
                <UsersPage />
              </RequireCap>
            }
          />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

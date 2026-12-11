import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './auth/AuthContext';
import { ProtectedRoute } from './auth/ProtectedRoute';
import { AppShell } from './components/AppShell';
import { CategoriesPage } from './pages/CategoriesPage';
import { DeclarationGuidePage } from './pages/DeclarationGuidePage';
import { DashboardPage } from './pages/DashboardPage';
import { ForgotPasswordPage } from './pages/ForgotPasswordPage';
import { HistoryPage } from './pages/HistoryPage';
import { LoginPage } from './pages/LoginPage';
import { PlaceholderPage } from './pages/PlaceholderPage';
import { RegisterPage } from './pages/RegisterPage';
import { ResetPasswordPage } from './pages/ResetPasswordPage';
import { SettingsPage } from './pages/SettingsPage';
import { SituationPage } from './pages/SituationPage';
import { VerifyEmailPage } from './pages/VerifyEmailPage';

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/forgot" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/verify" element={<VerifyEmailPage />} />
          <Route element={<ProtectedRoute />}>
          <Route path="/declaration" element={<DeclarationGuidePage />} />
            <Route element={<AppShell />}>
              <Route path="/" element={<DashboardPage />} />
              <Route path="/history" element={<HistoryPage />} />
              <Route path="/add" element={<Navigate to="/" replace />} />
              <Route
                path="/import"
                element={<PlaceholderPage title="Import a statement" description="Statement import arrives in a later release." />}
              />
              <Route
                path="/learn"
                element={<PlaceholderPage title="Learn" description="Explanations of the ideas behind your numbers will live here." />}
              />
              <Route
                path="/goals"
                element={<PlaceholderPage title="Goals" description="Goals arrive in a later release." />}
              />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="/settings/categories" element={<CategoriesPage />} />
              <Route path="/settings/situation" element={<SituationPage />} />
            </Route>
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}

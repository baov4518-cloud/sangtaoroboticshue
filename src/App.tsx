import { useEffect, useState } from 'react';
import { LogOut, ShieldCheck, Wrench } from 'lucide-react';
import { apiRequest } from './lib/api';
import type { AuthStatus, UserProfile } from './types';
import { AuthScreen } from './components/AuthScreen';
import { TestLabWorkspace } from './components/TestLabWorkspace';
import { AdminDashboard } from './components/AdminDashboard';

export default function App() {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatus>({
    adminConfigured: true,
    hasEnvAdminPasscode: false,
  });
  const [checkingStatus, setCheckingStatus] = useState(true);
  const [adminView, setAdminView] = useState<'admin' | 'lab'>('admin');

  useEffect(() => {
    apiRequest<AuthStatus>('/api/auth/status')
      .then((res) => setAuthStatus(res))
      .catch(() => {
        // Keep safe defaults if status check transiently fails
      })
      .finally(() => setCheckingStatus(false));
  }, []);

  function handleAuthenticated(nextToken: string, nextUser: UserProfile) {
    setToken(nextToken);
    setUser(nextUser);
    setAdminView(nextUser.role === 'admin' ? 'admin' : 'lab');
  }

  function handleLogout() {
    setToken(null);
    setUser(null);
    setAdminView('admin');
  }

  if (checkingStatus) {
    return (
      <div className="min-h-screen bg-[#f3f5f9] flex items-center justify-center text-sm text-[#657389]">
        Đang kết nối máy chủ R2 Test Lab...
      </div>
    );
  }

  if (!token || !user) {
    return (
      <AuthScreen
        authStatus={authStatus}
        onAuthenticated={handleAuthenticated}
        onAdminConfigured={() =>
          setAuthStatus((prev) => ({ ...prev, adminConfigured: true }))
        }
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#f3f5f9]">
      {/* Top Bar Contract: 3 clean zones */}
      <header className="bg-[#14253e] text-white px-4 sm:px-6 py-3.5 border-b border-white/10 no-print">
        <div className="max-w-[1392px] mx-auto flex items-center justify-between gap-6">
          {/* Zone 1: Single-line Brand Title */}
          <div className="font-display text-base sm:text-lg font-extrabold tracking-tight whitespace-nowrap shrink-0">
            R2 Test Lab · Robotics Huế 2026
          </div>

          {/* Zone 2: Concise Navigation Links */}
          <nav className="flex items-center gap-6 text-sm font-semibold">
            {user.role === 'admin' ? (
              <>
                <button
                  type="button"
                  onClick={() => setAdminView('admin')}
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer pb-0.5 border-b-2 transition-colors ${
                    adminView === 'admin'
                      ? 'border-[#9bc6ff] text-white'
                      : 'border-transparent text-[#b9c9df] hover:text-white'
                  }`}
                >
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>Quản trị BTC</span>
                </button>
                <button
                  type="button"
                  onClick={() => setAdminView('lab')}
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer pb-0.5 border-b-2 transition-colors ${
                    adminView === 'lab'
                      ? 'border-[#9bc6ff] text-white'
                      : 'border-transparent text-[#b9c9df] hover:text-white'
                  }`}
                >
                  <Wrench className="w-4 h-4 shrink-0" />
                  <span>Sa bàn R2</span>
                </button>
              </>
            ) : (
              <span className="text-xs sm:text-sm text-[#b9c9df] whitespace-nowrap shrink-0 truncate max-w-[260px]">
                {user.teamName}
                {user.organization ? ` · ${user.organization}` : ''}
              </span>
            )}
          </nav>

          {/* Zone 3: 1 Primary Action */}
          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden md:inline text-xs text-[#b9c9df] whitespace-nowrap">
              @{user.username}
            </span>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5 shrink-0" />
              <span>Đăng xuất</span>
            </button>
          </div>
        </div>
      </header>

      {user.role === 'admin' && adminView === 'admin' ? (
        <AdminDashboard token={token} />
      ) : (
        <TestLabWorkspace token={token} user={user} onUserUpdated={setUser} />
      )}
    </div>
  );
}

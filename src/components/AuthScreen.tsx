import { useState, type FormEvent } from 'react';
import { ShieldCheck, Users, UserPlus, Lock, ArrowRight } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { AuthStatus, UserProfile } from '../types';

type AuthMode = 'login' | 'register' | 'admin';

interface AuthScreenProps {
  authStatus: AuthStatus;
  onAuthenticated: (token: string, user: UserProfile) => void;
  onAdminConfigured: () => void;
}

export function AuthScreen({ authStatus, onAuthenticated, onAdminConfigured }: AuthScreenProps) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [username, setUsername] = useState('');
  const [teamName, setTeamName] = useState('');
  const [organization, setOrganization] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminConfirmPassword, setAdminConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleTeamLogin(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; user: UserProfile }>('/api/auth/login', {
        method: 'POST',
        body: { username, password },
      });
      onAuthenticated(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Đăng nhập thất bại.');
    } finally {
      setLoading(false);
    }
  }

  async function handleTeamRegister(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (password !== confirmPassword) {
      setError('Mật khẩu xác nhận không khớp.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; user: UserProfile }>('/api/auth/register', {
        method: 'POST',
        body: { username, teamName, organization, password },
      });
      onAuthenticated(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Đăng ký thất bại.');
    } finally {
      setLoading(false);
    }
  }

  async function handleAdminSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (!authStatus.adminConfigured) {
        if (adminPassword !== adminConfirmPassword) {
          setError('Mật khẩu quản trị xác nhận không khớp.');
          setLoading(false);
          return;
        }
        const res = await apiRequest<{ token: string; user: UserProfile }>('/api/auth/admin/setup', {
          method: 'POST',
          body: { password: adminPassword },
        });
        onAdminConfigured();
        onAuthenticated(res.token, res.user);
      } else {
        const res = await apiRequest<{ token: string; user: UserProfile }>('/api/auth/admin/login', {
          method: 'POST',
          body: { password: adminPassword },
        });
        onAuthenticated(res.token, res.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Xác thực quản trị thất bại.');
    } finally {
      setLoading(false);
    }
  }

  function switchMode(nextMode: AuthMode) {
    setMode(nextMode);
    setError('');
  }

  return (
    <div className="min-h-screen bg-[#f3f5f9] flex flex-col">
      <header className="bg-[#14253e] text-white px-6 py-5 border-b border-white/10">
        <div className="max-w-[1200px] mx-auto flex items-center justify-between gap-6">
          <div className="font-display text-lg font-extrabold tracking-tight whitespace-nowrap shrink-0">
            R2 Test Lab · Robotics Huế 2026
          </div>
          <div className="text-xs text-[#b9c9df] whitespace-nowrap shrink-0">
            Hệ thống máy chủ kiểm thử đồng bộ · 36 đề R2
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-[1200px] w-full mx-auto px-4 py-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <section className="lg:col-span-6 space-y-6 pt-2">
          <div className="space-y-3">
            <div className="text-xs font-bold tracking-widest uppercase text-[#1256b7]">
              Robotics Huế 2026 · Chung kết R2
            </div>
            <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-[#172338] leading-tight [text-wrap:balance]">
              Cổng kiểm thử sa bàn &amp; đồng bộ kết quả trực tuyến
            </h1>
            <p className="text-[15px] text-[#4e5d73] leading-relaxed max-w-xl">
              Mỗi đội thi đăng nhập bằng tài khoản riêng để bốc đề ngẫu nhiên không trùng lặp, bấm giờ 150 giây, chấm điểm cơ bản và lưu lịch sử kiểm thử lên máy chủ cho Ban Tổ Chức theo dõi.
            </p>
          </div>

          <div className="bg-white border border-[#dce3ed] rounded-xl p-4 space-y-3">
            <div className="text-xs font-bold text-[#657389] uppercase tracking-wider">
              Xem trước sa bàn thi đấu R2 (1375 × 687)
            </div>
            <img
              src="/assets/sa-ban-r2.jpg"
              alt="Sa bàn thi đấu Robotics Huế 2026"
              className="w-full rounded-lg border border-[#dce3ed] object-cover"
            />
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#657389]">
              <span>9 hoán vị × 4 màu Metro = 36 đề</span>
              <span aria-hidden="true">·</span>
              <span>Giới hạn 150 giây</span>
              <span aria-hidden="true">·</span>
              <span>Tối đa 380 điểm cơ bản</span>
            </div>
          </div>
        </section>

        <section className="lg:col-span-6 bg-white border border-[#dce3ed] rounded-xl p-6 sm:p-8">
          <div className="grid grid-cols-3 gap-1 p-1 bg-[#eef2f7] rounded-lg mb-6">
            <button
              type="button"
              onClick={() => switchMode('login')}
              className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-md text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                mode === 'login'
                  ? 'bg-white text-[#172338] shadow-xs'
                  : 'text-[#657389] hover:text-[#172338]'
              }`}
            >
              <Users className="w-4 h-4 shrink-0" />
              <span>Đăng nhập đội</span>
            </button>
            <button
              type="button"
              onClick={() => switchMode('register')}
              className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-md text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                mode === 'register'
                  ? 'bg-white text-[#172338] shadow-xs'
                  : 'text-[#657389] hover:text-[#172338]'
              }`}
            >
              <UserPlus className="w-4 h-4 shrink-0" />
              <span>Đăng ký đội</span>
            </button>
            <button
              type="button"
              onClick={() => switchMode('admin')}
              className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-md text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                mode === 'admin'
                  ? 'bg-white text-[#172338] shadow-xs'
                  : 'text-[#657389] hover:text-[#172338]'
              }`}
            >
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>Quản trị BTC</span>
            </button>
          </div>

          {error && (
            <div className="mb-4 px-3.5 py-2.5 rounded-lg bg-[#fee9eb] border border-[#f5c2c7] text-[#a21b38] text-sm font-medium">
              {error}
            </div>
          )}

          {mode === 'login' && (
            <form onSubmit={handleTeamLogin} className="space-y-4">
              <div>
                <h2 className="font-display text-xl font-bold text-[#172338]">Đăng nhập tài khoản Đội thi</h2>
                <p className="text-sm text-[#657389] mt-1">
                  Đồng bộ tiến độ bốc 36 đề và toàn bộ lượt test của đội bạn.
                </p>
              </div>

              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-[#4e5d73]">Tên đăng nhập</span>
                <input
                  type="text"
                  required
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Ví dụ: f-cyber"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-[#dce3ed] bg-white text-[#172338] text-sm focus:outline-none focus:border-[#1256b7]"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-[#4e5d73]">Mật khẩu</span>
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Nhập mật khẩu"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-[#dce3ed] bg-white text-[#172338] text-sm focus:outline-none focus:border-[#1256b7]"
                />
              </label>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 rounded-lg bg-[#1256b7] hover:bg-[#0e4596] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-50 cursor-pointer"
              >
                <span>{loading ? 'Đang đăng nhập...' : 'Vào phòng kiểm thử R2'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <div className="pt-2 border-t border-[#eef2f7] text-xs text-[#657389] flex items-center justify-between">
                <span>Đội của bạn chưa có tài khoản?</span>
                <button
                  type="button"
                  onClick={() => switchMode('register')}
                  className="text-[#1256b7] font-semibold hover:underline cursor-pointer"
                >
                  Đăng ký đội mới
                </button>
              </div>
            </form>
          )}

          {mode === 'register' && (
            <form onSubmit={handleTeamRegister} className="space-y-4">
              <div>
                <h2 className="font-display text-xl font-bold text-[#172338]">Đăng ký tài khoản Đội thi mới</h2>
                <p className="text-sm text-[#657389] mt-1">
                  Tạo tài khoản để lưu kết quả chạy thử lên máy chủ cho Ban Tổ Chức xem trực tiếp.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <label className="block space-y-1.5">
                  <span className="text-xs font-semibold text-[#4e5d73]">Tên đăng nhập *</span>
                  <input
                    type="text"
                    required
                    minLength={3}
                    maxLength={32}
                    pattern="[a-zA-Z0-9._-]+"
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="f-cyber-01"
                    className="w-full px-3.5 py-2.5 rounded-lg border border-[#dce3ed] bg-white text-[#172338] text-sm focus:outline-none focus:border-[#1256b7]"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs font-semibold text-[#4e5d73]">Tên đội / Robot *</span>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={80}
                    value={teamName}
                    onChange={(e) => setTeamName(e.target.value)}
                    placeholder="Ví dụ: F-Cyber"
                    className="w-full px-3.5 py-2.5 rounded-lg border border-[#dce3ed] bg-white text-[#172338] text-sm focus:outline-none focus:border-[#1256b7]"
                  />
                </label>
              </div>

              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-[#4e5d73]">Trường / Đơn vị (tuỳ chọn)</span>
                <input
                  type="text"
                  maxLength={100}
                  value={organization}
                  onChange={(e) => setOrganization(e.target.value)}
                  placeholder="Ví dụ: THPT Chuyên Quốc Học Huế"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-[#dce3ed] bg-white text-[#172338] text-sm focus:outline-none focus:border-[#1256b7]"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <label className="block space-y-1.5">
                  <span className="text-xs font-semibold text-[#4e5d73]">Mật khẩu (từ 6 ký tự) *</span>
                  <input
                    type="password"
                    required
                    minLength={6}
                    maxLength={128}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••"
                    className="w-full px-3.5 py-2.5 rounded-lg border border-[#dce3ed] bg-white text-[#172338] text-sm focus:outline-none focus:border-[#1256b7]"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs font-semibold text-[#4e5d73]">Nhập lại mật khẩu *</span>
                  <input
                    type="password"
                    required
                    minLength={6}
                    maxLength={128}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="••••••"
                    className="w-full px-3.5 py-2.5 rounded-lg border border-[#dce3ed] bg-white text-[#172338] text-sm focus:outline-none focus:border-[#1256b7]"
                  />
                </label>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 rounded-lg bg-[#1256b7] hover:bg-[#0e4596] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-50 cursor-pointer"
              >
                <span>{loading ? 'Đang tạo tài khoản...' : 'Đăng ký & Bắt đầu kiểm thử'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          )}

          {mode === 'admin' && (
            <form onSubmit={handleAdminSubmit} className="space-y-4">
              <div>
                <h2 className="font-display text-xl font-bold text-[#172338]">
                  {authStatus.adminConfigured
                    ? 'Đăng nhập Quản trị viên (BTC)'
                    : 'Thiết lập mật khẩu Quản trị viên lần đầu'}
                </h2>
                <p className="text-sm text-[#657389] mt-1">
                  {authStatus.adminConfigured
                    ? 'Xem toàn bộ danh sách đội thi, lượt chạy thử và thống kê 36 đề.'
                    : 'Máy chủ chưa có mật khẩu Quản trị. Hãy đặt mật khẩu lần đầu để khóa quyền Quản trị BTC.'}
                </p>
              </div>

              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-[#4e5d73]">
                  {authStatus.adminConfigured ? 'Mật khẩu / Passcode Quản trị' : 'Tạo mật khẩu Quản trị (từ 6 ký tự)'}
                </span>
                <input
                  type="password"
                  required
                  minLength={authStatus.adminConfigured ? 1 : 6}
                  maxLength={128}
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  placeholder="Nhập mật khẩu quản trị"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-[#dce3ed] bg-white text-[#172338] text-sm focus:outline-none focus:border-[#1256b7]"
                />
              </label>

              {!authStatus.adminConfigured && (
                <label className="block space-y-1.5">
                  <span className="text-xs font-semibold text-[#4e5d73]">Xác nhận mật khẩu Quản trị</span>
                  <input
                    type="password"
                    required
                    minLength={6}
                    maxLength={128}
                    value={adminConfirmPassword}
                    onChange={(e) => setAdminConfirmPassword(e.target.value)}
                    placeholder="Nhập lại mật khẩu quản trị"
                    className="w-full px-3.5 py-2.5 rounded-lg border border-[#dce3ed] bg-white text-[#172338] text-sm focus:outline-none focus:border-[#1256b7]"
                  />
                </label>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 rounded-lg bg-[#14253e] hover:bg-[#1e3557] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-50 cursor-pointer"
              >
                <Lock className="w-4 h-4" />
                <span>
                  {loading
                    ? 'Đang xác thực...'
                    : authStatus.adminConfigured
                      ? 'Mở Bảng điều khiển Quản trị'
                      : 'Xác nhận thiết lập & Đăng nhập BTC'}
                </span>
              </button>

              {authStatus.hasEnvAdminPasscode && (
                <p className="text-xs text-[#657389]">
                  Đang sử dụng biến môi trường ADMIN_PASSCODE cấu hình trên máy chủ.
                </p>
              )}
            </form>
          )}
        </section>
      </main>
    </div>
  );
}

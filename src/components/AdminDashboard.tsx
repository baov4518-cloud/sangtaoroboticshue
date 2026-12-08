import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, Search, ArrowLeft, Download, Trash2, Eye } from 'lucide-react';
import { apiRequest, downloadCsv } from '../lib/api';
import { COLOR_NAMES, R2_CASES, pad2 } from '../lib/r2Cases';
import type {
  AdminCaseStat,
  AdminRunItem,
  AdminTeamSummary,
  TestRun,
  UserProfile,
} from '../types';
import { CubeBadge } from './CubeBadge';

interface AdminDashboardProps {
  token: string;
}

type AdminTab = 'teams' | 'runs' | 'cases';

export function AdminDashboard({ token }: AdminDashboardProps) {
  const [tab, setTab] = useState<AdminTab>('teams');
  const [teams, setTeams] = useState<AdminTeamSummary[]>([]);
  const [runs, setRuns] = useState<AdminRunItem[]>([]);
  const [caseStats, setCaseStats] = useState<AdminCaseStat[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  // Team filters
  const [teamQuery, setTeamQuery] = useState('');
  const [teamStatusFilter, setTeamStatusFilter] = useState<'all' | 'has_pass' | 'untested'>('all');

  // Run filters
  const [runQuery, setRunQuery] = useState('');
  const [runTeamFilter, setRunTeamFilter] = useState('all');
  const [runCaseFilter, setRunCaseFilter] = useState('all');
  const [runResultFilter, setRunResultFilter] = useState<'all' | 'pass' | 'fail'>('all');

  // Team drill-down
  const [selectedTeamDetail, setSelectedTeamDetail] = useState<{
    team: UserProfile;
    runs: TestRun[];
  } | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const loadOverview = useCallback(
    async (silent = false) => {
      if (silent) setRefreshing(true);
      else setLoading(true);
      setError('');
      try {
        const res = await apiRequest<{
          teams: AdminTeamSummary[];
          runs: AdminRunItem[];
          caseStats: AdminCaseStat[];
        }>('/api/admin/overview', { token });
        setTeams(res.teams);
        setRuns(res.runs);
        setCaseStats(res.caseStats);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Không tải được dữ liệu quản trị.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [token],
  );

  useEffect(() => {
    void loadOverview(false);
    const id = window.setInterval(() => {
      void loadOverview(true);
    }, 15000);
    return () => window.clearInterval(id);
  }, [loadOverview]);

  async function openTeamDetail(teamId: string) {
    setLoadingDetail(true);
    setError('');
    try {
      const res = await apiRequest<{ team: UserProfile; runs: TestRun[] }>(
        `/api/admin/teams/${encodeURIComponent(teamId)}`,
        { token },
      );
      setSelectedTeamDetail(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không tải được chi tiết đội.');
    } finally {
      setLoadingDetail(false);
    }
  }

  async function handleDeleteTeam(team: AdminTeamSummary) {
    if (
      !window.confirm(
        `Xóa tài khoản "${team.teamName}" (@${team.username}) và toàn bộ ${team.runCount} lượt test của đội này?`,
      )
    ) {
      return;
    }
    try {
      await apiRequest(`/api/admin/teams/${encodeURIComponent(team.id)}`, {
        method: 'DELETE',
        token,
      });
      if (selectedTeamDetail?.team.id === team.id) {
        setSelectedTeamDetail(null);
      }
      await loadOverview(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể xóa đội thi.');
    }
  }

  async function handleDeleteRun(runId: string) {
    if (!window.confirm('Xóa lượt test này khỏi hệ thống?')) return;
    try {
      await apiRequest(`/api/admin/runs/${encodeURIComponent(runId)}`, {
        method: 'DELETE',
        token,
      });
      if (selectedTeamDetail) {
        setSelectedTeamDetail({
          ...selectedTeamDetail,
          runs: selectedTeamDetail.runs.filter((r) => r.id !== runId),
        });
      }
      await loadOverview(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể xóa lượt test.');
    }
  }

  const kpis = useMemo(() => {
    const totalTeams = teams.length;
    const totalRuns = runs.length;
    const passRuns = runs.filter((r) => r.pass);
    const bestScore = runs.length > 0 ? Math.max(...runs.map((r) => r.score)) : null;
    const fastestPass = passRuns.length > 0 ? Math.min(...passRuns.map((r) => r.elapsed)) : null;
    const passRate = totalRuns > 0 ? Math.round((passRuns.length / totalRuns) * 100) : 0;
    return { totalTeams, totalRuns, passCount: passRuns.length, passRate, bestScore, fastestPass };
  }, [teams, runs]);

  const filteredTeams = useMemo(() => {
    const q = teamQuery.trim().toLowerCase();
    return teams
      .filter((t) => {
        if (teamStatusFilter === 'has_pass' && t.passedCasesCount === 0) return false;
        if (teamStatusFilter === 'untested' && t.runCount > 0) return false;
        if (!q) return true;
        return (
          t.teamName.toLowerCase().includes(q) ||
          t.username.toLowerCase().includes(q) ||
          t.organization.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (b.passedCasesCount !== a.passedCasesCount) return b.passedCasesCount - a.passedCasesCount;
        if ((b.bestScore ?? -1) !== (a.bestScore ?? -1)) return (b.bestScore ?? -1) - (a.bestScore ?? -1);
        return b.runCount - a.runCount;
      });
  }, [teams, teamQuery, teamStatusFilter]);

  const filteredRuns = useMemo(() => {
    const q = runQuery.trim().toLowerCase();
    return runs.filter((r) => {
      if (runTeamFilter !== 'all' && r.userId !== runTeamFilter) return false;
      if (runCaseFilter !== 'all' && r.caseId !== Number(runCaseFilter)) return false;
      if (runResultFilter === 'pass' && !r.pass) return false;
      if (runResultFilter === 'fail' && r.pass) return false;
      if (!q) return true;
      return (
        r.team.toLowerCase().includes(q) ||
        r.accountTeamName.toLowerCase().includes(q) ||
        r.accountUsername.toLowerCase().includes(q) ||
        r.notes.toLowerCase().includes(q)
      );
    });
  }, [runs, runQuery, runTeamFilter, runCaseFilter, runResultFilter]);

  // Team Drill-Down View
  if (selectedTeamDetail) {
    const { team, runs: teamRuns } = selectedTeamDetail;
    const byCase = new Map<number, TestRun[]>();
    for (const r of teamRuns) {
      const list = byCase.get(r.caseId) || [];
      list.push(r);
      byCase.set(r.caseId, list);
    }
    const passedCases = R2_CASES.filter((c) => (byCase.get(c.id) || []).some((r) => r.pass)).length;

    return (
      <div className="max-w-[1392px] mx-auto px-4 py-5 space-y-4">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <button
            type="button"
            onClick={() => setSelectedTeamDetail(null)}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#dce3ed] bg-white hover:border-[#1256b7] text-sm font-semibold cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Quay lại danh sách đội</span>
          </button>

          <button
            type="button"
            onClick={() =>
              downloadCsv(`R2_${team.username}_ket_qua.csv`, [
                [
                  'Ngày giờ',
                  'Tài khoản',
                  'Tên đội',
                  'Đơn vị',
                  'Nhãn robot',
                  'Đề',
                  'Đúng',
                  'Sai',
                  'Xuất phát',
                  'Metro',
                  'Về đích',
                  'Reset',
                  'Giây',
                  'Điểm',
                  'Kết quả',
                  'Ghi chú',
                ],
                ...teamRuns.map((r) => [
                  r.at,
                  team.username,
                  team.teamName,
                  team.organization,
                  r.team,
                  pad2(r.caseId),
                  r.correct,
                  r.wrong,
                  Number(r.depart),
                  Number(r.metroOK),
                  Number(r.home),
                  r.resets,
                  r.elapsed,
                  r.score,
                  r.pass ? 'PASS' : 'FAIL',
                  r.notes,
                ]),
              ])
            }
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#dce3ed] bg-white hover:border-[#1256b7] text-sm font-semibold cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Xuất CSV của đội này</span>
          </button>
        </div>

        <section className="bg-white border border-[#dce3ed] rounded-xl p-5">
          <div className="flex items-start justify-between gap-4 flex-wrap">
            <div>
              <h2 className="font-display text-2xl font-bold text-[#172338]">{team.teamName}</h2>
              <div className="text-sm text-[#657389] mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                <span>@{team.username}</span>
                {team.organization && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{team.organization}</span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span>Đề hiện tại: Đề {pad2(team.currentCase)}</span>
                <span aria-hidden="true">·</span>
                <span>Hoạt động: {new Date(team.lastActiveAt).toLocaleString('vi-VN')}</span>
              </div>
            </div>
            <div className="flex items-center gap-6 text-right">
              <div>
                <div className="text-xs text-[#657389]">Đề đã Pass</div>
                <strong className="text-xl font-bold font-mono-num text-[#172338]">
                  {passedCases}/36
                </strong>
              </div>
              <div>
                <div className="text-xs text-[#657389]">Chu kỳ bốc</div>
                <strong className="text-xl font-bold font-mono-num text-[#172338]">
                  {team.drawnCases.length}/36
                </strong>
              </div>
              <div>
                <div className="text-xs text-[#657389]">Tổng lượt test</div>
                <strong className="text-xl font-bold font-mono-num text-[#172338]">
                  {teamRuns.length}
                </strong>
              </div>
            </div>
          </div>
        </section>

        <section className="bg-white border border-[#dce3ed] rounded-xl p-5">
          <h3 className="font-display text-base font-bold text-[#172338] mb-3">
            Lịch sử lượt test của {team.teamName}
          </h3>
          <div className="overflow-auto max-h-[420px]">
            <table className="w-full border-collapse whitespace-nowrap text-left text-[13px]">
              <thead>
                <tr className="text-xs text-[#657389] bg-[#f4f6fa]">
                  <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Ngày giờ</th>
                  <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Robot</th>
                  <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Đề</th>
                  <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Đúng</th>
                  <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Sai</th>
                  <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Metro</th>
                  <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Reset</th>
                  <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Giây</th>
                  <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Điểm</th>
                  <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Kết quả</th>
                  <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Ghi chú</th>
                  <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]"></th>
                </tr>
              </thead>
              <tbody>
                {teamRuns.length === 0 ? (
                  <tr>
                    <td colSpan={12} className="p-4 text-[#657389]">
                      Đội này chưa lưu lượt test nào.
                    </td>
                  </tr>
                ) : (
                  teamRuns.map((r) => (
                    <tr key={r.id} className="hover:bg-[#f8fafc]">
                      <td className="p-2.5 border-b border-[#dce3ed] font-mono-num text-xs">
                        {new Date(r.at).toLocaleString('vi-VN')}
                      </td>
                      <td className="p-2.5 border-b border-[#dce3ed] font-medium">{r.team}</td>
                      <td className="p-2.5 border-b border-[#dce3ed] font-mono-num font-bold">
                        {pad2(r.caseId)}
                      </td>
                      <td className="p-2.5 border-b border-[#dce3ed] font-mono-num">{r.correct}</td>
                      <td className="p-2.5 border-b border-[#dce3ed] font-mono-num">{r.wrong}</td>
                      <td className="p-2.5 border-b border-[#dce3ed]">{r.metroOK ? 'Có' : 'Không'}</td>
                      <td className="p-2.5 border-b border-[#dce3ed] font-mono-num">{r.resets}</td>
                      <td className="p-2.5 border-b border-[#dce3ed] font-mono-num">{r.elapsed}</td>
                      <td className="p-2.5 border-b border-[#dce3ed] font-mono-num font-bold">{r.score}</td>
                      <td className="p-2.5 border-b border-[#dce3ed]">
                        <span
                          className={`inline-block rounded text-[11px] font-extrabold px-2 py-0.5 ${
                            r.pass ? 'bg-[#e1f6ea] text-[#087a51]' : 'bg-[#fee9eb] text-[#a21b38]'
                          }`}
                        >
                          {r.pass ? 'PASS' : 'FAIL'}
                        </span>
                      </td>
                      <td className="p-2.5 border-b border-[#dce3ed] max-w-[260px] truncate" title={r.notes}>
                        {r.notes || '—'}
                      </td>
                      <td className="p-2.5 border-b border-[#dce3ed]">
                        <button
                          type="button"
                          onClick={() => handleDeleteRun(r.id)}
                          className="p-1.5 rounded text-[#a21b38] hover:bg-[#fee9eb] cursor-pointer"
                          title="Xóa lượt test"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="bg-white border border-[#dce3ed] rounded-xl p-5">
          <h3 className="font-display text-base font-bold text-[#172338] mb-3">
            Ma trận 36 đề của {team.teamName}
          </h3>
          <div className="overflow-auto max-h-[380px]">
            <table className="w-full border-collapse whitespace-nowrap text-left text-[13px]">
              <thead>
                <tr className="text-xs text-[#657389] bg-[#f4f6fa]">
                  <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Đề</th>
                  <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Đỏ</th>
                  <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Vàng</th>
                  <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Lá</th>
                  <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Dương</th>
                  <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Metro</th>
                  <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Số lượt</th>
                  <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Điểm cao nhất</th>
                  <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Trạng thái</th>
                </tr>
              </thead>
              <tbody>
                {R2_CASES.map((c) => {
                  const ls = byCase.get(c.id) || [];
                  const pass = ls.some((x) => x.pass);
                  return (
                    <tr key={c.id} className="hover:bg-[#f8fafc]">
                      <td className="p-2.5 border-b border-[#dce3ed] font-mono-num font-bold">
                        {pad2(c.id)}
                      </td>
                      {c.p.map((v, i) => (
                        <td key={i} className="p-2.5 border-b border-[#dce3ed]">
                          <CubeBadge colorIndex={v} size="sm" />
                        </td>
                      ))}
                      <td className="p-2.5 border-b border-[#dce3ed]">
                        <CubeBadge colorIndex={c.m} size="sm" />
                      </td>
                      <td className="p-2.5 border-b border-[#dce3ed] font-mono-num">{ls.length}</td>
                      <td className="p-2.5 border-b border-[#dce3ed] font-mono-num">
                        {ls.length > 0 ? Math.max(...ls.map((x) => x.score)) : '—'}
                      </td>
                      <td className="p-2.5 border-b border-[#dce3ed]">
                        <span
                          className={`inline-block rounded text-[11px] font-extrabold px-2 py-0.5 ${
                            pass
                              ? 'bg-[#e1f6ea] text-[#087a51]'
                              : ls.length > 0
                                ? 'bg-[#fee9eb] text-[#a21b38]'
                                : 'bg-[#edf0f5] text-[#55657b]'
                          }`}
                        >
                          {pass ? 'PASS' : ls.length > 0 ? 'FAIL' : 'CHƯA TEST'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="max-w-[1392px] mx-auto px-4 py-5 space-y-4">
      {/* 4 System KPI Cards */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-[#dce3ed] rounded-xl px-4 py-3.5">
          <span className="text-xs text-[#657389] font-medium">Đội thi đã đăng ký</span>
          <strong className="block text-2xl font-bold text-[#172338] font-mono-num mt-0.5">
            {loading ? '…' : kpis.totalTeams}
          </strong>
        </div>
        <div className="bg-white border border-[#dce3ed] rounded-xl px-4 py-3.5">
          <span className="text-xs text-[#657389] font-medium">Tổng lượt test toàn hệ thống</span>
          <strong className="block text-2xl font-bold text-[#172338] font-mono-num mt-0.5">
            {loading ? '…' : kpis.totalRuns}
          </strong>
        </div>
        <div className="bg-white border border-[#dce3ed] rounded-xl px-4 py-3.5">
          <span className="text-xs text-[#657389] font-medium">Lượt đạt Pass (380đ, 0 reset)</span>
          <strong className="block text-2xl font-bold text-[#087a51] font-mono-num mt-0.5">
            {loading ? '…' : `${kpis.passCount} (${kpis.passRate}%)`}
          </strong>
        </div>
        <div className="bg-white border border-[#dce3ed] rounded-xl px-4 py-3.5">
          <span className="text-xs text-[#657389] font-medium">Điểm cao nhất · Pass nhanh nhất</span>
          <strong className="block text-2xl font-bold text-[#172338] font-mono-num mt-0.5">
            {loading
              ? '…'
              : `${kpis.bestScore !== null ? kpis.bestScore : '—'} · ${
                  kpis.fastestPass !== null ? `${kpis.fastestPass}s` : '—'
                }`}
          </strong>
        </div>
      </section>

      {error && (
        <div className="px-4 py-3 rounded-xl bg-[#fee9eb] border border-[#f5c2c7] text-[#a21b38] text-sm font-medium">
          {error}
        </div>
      )}

      {/* Main Admin Toolbar & Tabs */}
      <section className="bg-white border border-[#dce3ed] rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-1 p-1 bg-[#eef2f7] rounded-lg">
            <button
              type="button"
              onClick={() => setTab('teams')}
              className={`px-3.5 py-1.5 rounded-md text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                tab === 'teams' ? 'bg-white text-[#172338] shadow-xs' : 'text-[#657389] hover:text-[#172338]'
              }`}
            >
              Các đội thi ({teams.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('runs')}
              className={`px-3.5 py-1.5 rounded-md text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                tab === 'runs' ? 'bg-white text-[#172338] shadow-xs' : 'text-[#657389] hover:text-[#172338]'
              }`}
            >
              Nhật ký toàn giải ({runs.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('cases')}
              className={`px-3.5 py-1.5 rounded-md text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                tab === 'cases' ? 'bg-white text-[#172338] shadow-xs' : 'text-[#657389] hover:text-[#172338]'
              }`}
            >
              Thống kê 36 đề
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadOverview(true)}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#dce3ed] bg-white hover:border-[#1256b7] text-xs sm:text-sm font-semibold whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>Làm mới</span>
            </button>

            <button
              type="button"
              onClick={() =>
                downloadCsv('R2_BTC_toan_giai.csv', [
                  [
                    'Ngày giờ',
                    'Tài khoản',
                    'Tên đội',
                    'Đơn vị',
                    'Robot ghi nhận',
                    'Đề',
                    'Cặp Đỏ',
                    'Cặp Vàng',
                    'Cặp Lá',
                    'Cặp Dương',
                    'Metro',
                    'Đúng',
                    'Sai',
                    'Xuất phát',
                    'Metro đạt',
                    'Về đích',
                    'Reset',
                    'Giây',
                    'Điểm',
                    'Kết quả',
                    'Ghi chú',
                  ],
                  ...runs.map((r) => {
                    const c = R2_CASES[r.caseId - 1];
                    return [
                      r.at,
                      r.accountUsername,
                      r.accountTeamName,
                      r.accountOrganization,
                      r.team,
                      pad2(r.caseId),
                      ...c.p.map((v) => COLOR_NAMES[v]),
                      COLOR_NAMES[c.m],
                      r.correct,
                      r.wrong,
                      Number(r.depart),
                      Number(r.metroOK),
                      Number(r.home),
                      r.resets,
                      r.elapsed,
                      r.score,
                      r.pass ? 'PASS' : 'FAIL',
                      r.notes,
                    ];
                  }),
                ])
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#1256b7] hover:bg-[#0e4596] text-white text-xs sm:text-sm font-semibold whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Xuất CSV toàn giải</span>
            </button>
          </div>
        </div>

        {/* TAB 1: TEAMS */}
        {tab === 'teams' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="relative flex-1 min-w-[220px] max-w-md">
                <Search className="w-4 h-4 text-[#657389] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={teamQuery}
                  onChange={(e) => setTeamQuery(e.target.value)}
                  placeholder="Tìm tên đội, tài khoản hoặc trường/đơn vị..."
                  className="w-full pl-9 pr-3 py-2 rounded-lg border border-[#dce3ed] bg-white text-sm"
                />
              </div>

              <select
                value={teamStatusFilter}
                onChange={(e) => setTeamStatusFilter(e.target.value as 'all' | 'has_pass' | 'untested')}
                className="px-3 py-2 rounded-lg border border-[#dce3ed] bg-white text-sm"
              >
                <option value="all">Tất cả đội</option>
                <option value="has_pass">Đã có đề Pass</option>
                <option value="untested">Chưa test lượt nào</option>
              </select>
            </div>

            <div className="overflow-auto max-h-[520px]">
              <table className="w-full border-collapse whitespace-nowrap text-left text-[13px]">
                <thead>
                  <tr className="text-xs text-[#657389] bg-[#f4f6fa]">
                    <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Hạng</th>
                    <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Đội / Robot</th>
                    <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Đơn vị</th>
                    <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Tài khoản</th>
                    <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Đề hiện tại</th>
                    <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Đã bốc</th>
                    <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Lượt test</th>
                    <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Đề Pass</th>
                    <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Điểm cao nhất</th>
                    <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Pass nhanh nhất</th>
                    <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Cập nhật</th>
                    <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr>
                      <td colSpan={12} className="p-4 text-[#657389]">
                        Đang tải danh sách đội từ máy chủ...
                      </td>
                    </tr>
                  ) : filteredTeams.length === 0 ? (
                    <tr>
                      <td colSpan={12} className="p-4 text-[#657389]">
                        Chưa có đội thi nào phù hợp bộ lọc.
                      </td>
                    </tr>
                  ) : (
                    filteredTeams.map((t, index) => (
                      <tr key={t.id} className="hover:bg-[#f8fafc]">
                        <td className="p-2.5 border-b border-[#dce3ed] font-mono-num text-[#657389]">
                          #{index + 1}
                        </td>
                        <td className="p-2.5 border-b border-[#dce3ed] font-bold text-[#172338]">
                          {t.teamName}
                        </td>
                        <td className="p-2.5 border-b border-[#dce3ed] text-[#4e5d73]">
                          {t.organization || '—'}
                        </td>
                        <td className="p-2.5 border-b border-[#dce3ed] font-mono-num text-xs text-[#657389]">
                          @{t.username}
                        </td>
                        <td className="p-2.5 border-b border-[#dce3ed] font-mono-num">
                          Đề {pad2(t.currentCase)}
                        </td>
                        <td className="p-2.5 border-b border-[#dce3ed] font-mono-num">
                          {t.drawnCount}/36
                        </td>
                        <td className="p-2.5 border-b border-[#dce3ed] font-mono-num">{t.runCount}</td>
                        <td className="p-2.5 border-b border-[#dce3ed] font-mono-num">
                          <span
                            className={`inline-block rounded text-[11px] font-extrabold px-2 py-0.5 ${
                              t.passedCasesCount > 0
                                ? 'bg-[#e1f6ea] text-[#087a51]'
                                : 'bg-[#edf0f5] text-[#55657b]'
                            }`}
                          >
                            {t.passedCasesCount}/36
                          </span>
                        </td>
                        <td className="p-2.5 border-b border-[#dce3ed] font-mono-num font-bold">
                          {t.bestScore !== null ? t.bestScore : '—'}
                        </td>
                        <td className="p-2.5 border-b border-[#dce3ed] font-mono-num">
                          {t.fastestPass !== null ? `${t.fastestPass}s` : '—'}
                        </td>
                        <td className="p-2.5 border-b border-[#dce3ed] font-mono-num text-xs text-[#657389]">
                          {t.lastRunAt
                            ? new Date(t.lastRunAt).toLocaleString('vi-VN')
                            : new Date(t.lastActiveAt).toLocaleString('vi-VN')}
                        </td>
                        <td className="p-2.5 border-b border-[#dce3ed]">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={loadingDetail}
                              onClick={() => void openTeamDetail(t.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[#dce3ed] bg-white hover:border-[#1256b7] text-[#1256b7] text-xs font-semibold cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>Chi tiết</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteTeam(t)}
                              className="p-1.5 rounded-md border border-[#dce3ed] bg-white hover:border-[#a21b38] text-[#a21b38] cursor-pointer"
                              title="Xóa tài khoản đội"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 2: ALL RUNS */}
        {tab === 'runs' && (
          <div className="space-y-3">
            <div className="flex items-center gap-2.5 flex-wrap">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-4 h-4 text-[#657389] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={runQuery}
                  onChange={(e) => setRunQuery(e.target.value)}
                  placeholder="Tìm đội, tài khoản hoặc ghi chú..."
                  className="w-full pl-9 pr-3 py-2 rounded-lg border border-[#dce3ed] bg-white text-sm"
                />
              </div>

              <select
                value={runTeamFilter}
                onChange={(e) => setRunTeamFilter(e.target.value)}
                className="px-3 py-2 rounded-lg border border-[#dce3ed] bg-white text-sm"
              >
                <option value="all">Tất cả đội</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.teamName}
                  </option>
                ))}
              </select>

              <select
                value={runCaseFilter}
                onChange={(e) => setRunCaseFilter(e.target.value)}
                className="px-3 py-2 rounded-lg border border-[#dce3ed] bg-white text-sm"
              >
                <option value="all">Tất cả 36 đề</option>
                {R2_CASES.map((c) => (
                  <option key={c.id} value={c.id}>
                    Đề {pad2(c.id)}
                  </option>
                ))}
              </select>

              <select
                value={runResultFilter}
                onChange={(e) => setRunResultFilter(e.target.value as 'all' | 'pass' | 'fail')}
                className="px-3 py-2 rounded-lg border border-[#dce3ed] bg-white text-sm"
              >
                <option value="all">Mọi kết quả</option>
                <option value="pass">Chỉ PASS</option>
                <option value="fail">Chỉ FAIL</option>
              </select>
            </div>

            <div className="overflow-auto max-h-[520px]">
              <table className="w-full border-collapse whitespace-nowrap text-left text-[13px]">
                <thead>
                  <tr className="text-xs text-[#657389] bg-[#f4f6fa]">
                    <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Ngày giờ</th>
                    <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Đội đăng ký</th>
                    <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Robot</th>
                    <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Đề</th>
                    <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Đúng</th>
                    <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Sai</th>
                    <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Metro</th>
                    <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Reset</th>
                    <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Giây</th>
                    <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Điểm</th>
                    <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Kết quả</th>
                    <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Ghi chú</th>
                    <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]"></th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRuns.length === 0 ? (
                    <tr>
                      <td colSpan={13} className="p-4 text-[#657389]">
                        Không có lượt test nào phù hợp.
                      </td>
                    </tr>
                  ) : (
                    filteredRuns.map((r) => (
                      <tr key={r.id} className="hover:bg-[#f8fafc]">
                        <td className="p-2.5 border-b border-[#dce3ed] font-mono-num text-xs">
                          {new Date(r.at).toLocaleString('vi-VN')}
                        </td>
                        <td className="p-2.5 border-b border-[#dce3ed]">
                          <button
                            type="button"
                            onClick={() => void openTeamDetail(r.userId)}
                            className="font-semibold text-[#1256b7] hover:underline cursor-pointer"
                          >
                            {r.accountTeamName}
                          </button>
                        </td>
                        <td className="p-2.5 border-b border-[#dce3ed]">{r.team}</td>
                        <td className="p-2.5 border-b border-[#dce3ed] font-mono-num font-bold">
                          {pad2(r.caseId)}
                        </td>
                        <td className="p-2.5 border-b border-[#dce3ed] font-mono-num">{r.correct}</td>
                        <td className="p-2.5 border-b border-[#dce3ed] font-mono-num">{r.wrong}</td>
                        <td className="p-2.5 border-b border-[#dce3ed]">{r.metroOK ? 'Có' : 'Không'}</td>
                        <td className="p-2.5 border-b border-[#dce3ed] font-mono-num">{r.resets}</td>
                        <td className="p-2.5 border-b border-[#dce3ed] font-mono-num">{r.elapsed}</td>
                        <td className="p-2.5 border-b border-[#dce3ed] font-mono-num font-bold">{r.score}</td>
                        <td className="p-2.5 border-b border-[#dce3ed]">
                          <span
                            className={`inline-block rounded text-[11px] font-extrabold px-2 py-0.5 ${
                              r.pass ? 'bg-[#e1f6ea] text-[#087a51]' : 'bg-[#fee9eb] text-[#a21b38]'
                            }`}
                          >
                            {r.pass ? 'PASS' : 'FAIL'}
                          </span>
                        </td>
                        <td className="p-2.5 border-b border-[#dce3ed] max-w-[240px] truncate" title={r.notes}>
                          {r.notes || '—'}
                        </td>
                        <td className="p-2.5 border-b border-[#dce3ed]">
                          <button
                            type="button"
                            onClick={() => void handleDeleteRun(r.id)}
                            className="p-1.5 rounded text-[#a21b38] hover:bg-[#fee9eb] cursor-pointer"
                            title="Xóa lượt test"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 3: 36 CASES STATS */}
        {tab === 'cases' && (
          <div className="overflow-auto max-h-[540px]">
            <table className="w-full border-collapse whitespace-nowrap text-left text-[13px]">
              <thead>
                <tr className="text-xs text-[#657389] bg-[#f4f6fa]">
                  <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Đề</th>
                  <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Đỏ</th>
                  <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Vàng</th>
                  <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Lá</th>
                  <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Dương</th>
                  <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Metro</th>
                  <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Tổng lượt chạy</th>
                  <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Số lượt Pass</th>
                  <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Số đội Pass</th>
                  <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Điểm TB</th>
                  <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Điểm cao nhất</th>
                </tr>
              </thead>
              <tbody>
                {R2_CASES.map((c) => {
                  const stat = caseStats.find((s) => s.caseId === c.id);
                  return (
                    <tr key={c.id} className="hover:bg-[#f8fafc]">
                      <td className="p-2.5 border-b border-[#dce3ed] font-mono-num font-bold">
                        {pad2(c.id)}
                      </td>
                      {c.p.map((v, i) => (
                        <td key={i} className="p-2.5 border-b border-[#dce3ed]">
                          <CubeBadge colorIndex={v} size="sm" />
                        </td>
                      ))}
                      <td className="p-2.5 border-b border-[#dce3ed]">
                        <CubeBadge colorIndex={c.m} size="sm" />
                      </td>
                      <td className="p-2.5 border-b border-[#dce3ed] font-mono-num">
                        {stat?.attempts ?? 0}
                      </td>
                      <td className="p-2.5 border-b border-[#dce3ed] font-mono-num text-[#087a51] font-semibold">
                        {stat?.passes ?? 0}
                      </td>
                      <td className="p-2.5 border-b border-[#dce3ed] font-mono-num">
                        {stat?.teamsPassed ?? 0}
                      </td>
                      <td className="p-2.5 border-b border-[#dce3ed] font-mono-num">
                        {stat?.avgScore !== null && stat?.avgScore !== undefined ? stat.avgScore : '—'}
                      </td>
                      <td className="p-2.5 border-b border-[#dce3ed] font-mono-num font-bold">
                        {stat?.bestScore !== null && stat?.bestScore !== undefined ? stat.bestScore : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

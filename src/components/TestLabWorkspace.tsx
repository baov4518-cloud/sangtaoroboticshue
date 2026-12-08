import { useEffect, useMemo, useRef, useState } from 'react';
import {
  COLOR_HEX,
  COLOR_NAMES,
  COLOR_SHORT,
  MARKER_POSITIONS,
  METRO_MARKER_POS,
  R2_CASES,
  calculateR2Score,
  pad2,
} from '../lib/r2Cases';
import { apiRequest, downloadCsv } from '../lib/api';
import type { TestRun, UserProfile } from '../types';
import { ColorSwatch, CubeBadge } from './CubeBadge';

interface TestLabWorkspaceProps {
  token: string;
  user: UserProfile;
  onUserUpdated: (user: UserProfile) => void;
}

type MatrixFilter = 'all' | 'untested' | 'notpass' | 'pass';

export function TestLabWorkspace({ token, user, onUserUpdated }: TestLabWorkspaceProps) {
  const [runs, setRuns] = useState<TestRun[]>([]);
  const [loadingRuns, setLoadingRuns] = useState(true);
  const [currentCaseId, setCurrentCaseId] = useState<number>(user.currentCase || 1);
  const [drawnCases, setDrawnCases] = useState<number[]>(user.drawnCases || []);

  // Timer state (150s countdown)
  const [timerRunning, setTimerRunning] = useState(false);
  const [timerElapsed, setTimerElapsed] = useState(0);
  const startedAtRef = useRef<number>(0);

  // Form state
  const [teamLabel, setTeamLabel] = useState(user.teamName);
  const [correct, setCorrect] = useState('0');
  const [wrong, setWrong] = useState('0');
  const [resets, setResets] = useState('0');
  const [elapsedInput, setElapsedInput] = useState('');
  const [depart, setDepart] = useState(false);
  const [metroOK, setMetroOK] = useState(false);
  const [home, setHome] = useState(false);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Matrix filter
  const [filter, setFilter] = useState<MatrixFilter>('all');

  useEffect(() => {
    let active = true;
    setLoadingRuns(true);
    apiRequest<{ runs: TestRun[] }>('/api/runs', { token })
      .then((res) => {
        if (active) setRuns(res.runs);
      })
      .catch((err) => {
        if (active) setErrorMsg(err instanceof Error ? err.message : 'Không tải được dữ liệu.');
      })
      .finally(() => {
        if (active) setLoadingRuns(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => {
      const t = (performance.now() - startedAtRef.current) / 1000;
      if (t >= 150) {
        window.clearInterval(id);
        setTimerRunning(false);
        setTimerElapsed(150);
        setElapsedInput('150.0');
      } else {
        setTimerElapsed(t);
      }
    }, 100);
    return () => window.clearInterval(id);
  }, [timerRunning]);

  const activeCase = R2_CASES[currentCaseId - 1] || R2_CASES[0];

  const runsByCase = useMemo(() => {
    const map = new Map<number, TestRun[]>();
    for (const r of runs) {
      const list = map.get(r.caseId) || [];
      list.push(r);
      map.set(r.caseId, list);
    }
    return map;
  }, [runs]);

  const passedCasesCount = useMemo(
    () => R2_CASES.filter((c) => (runsByCase.get(c.id) || []).some((r) => r.pass)).length,
    [runsByCase],
  );

  const scorePreview = useMemo(() => {
    const parseNum = (v: string) => (v.trim() === '' ? NaN : Number(v));
    return calculateR2Score({
      correct: parseNum(correct),
      wrong: parseNum(wrong),
      resets: parseNum(resets),
      elapsed: parseNum(elapsedInput),
      depart,
      metroOK,
      home,
    });
  }, [correct, wrong, resets, elapsedInput, depart, metroOK, home]);

  async function syncTeamState(nextCase: number, nextDrawn: number[]) {
    try {
      const res = await apiRequest<{ user: UserProfile }>('/api/team/state', {
        method: 'PUT',
        token,
        body: { currentCase: nextCase, drawnCases: nextDrawn },
      });
      onUserUpdated(res.user);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Lỗi đồng bộ trạng thái đề.');
    }
  }

  function startTimer() {
    if (timerRunning) return;
    startedAtRef.current = performance.now();
    setElapsedInput('');
    setTimerElapsed(0);
    setTimerRunning(true);
  }

  function stopTimer() {
    if (!timerRunning) return;
    const t = Math.min(150, (performance.now() - startedAtRef.current) / 1000);
    setTimerRunning(false);
    setTimerElapsed(t);
    setElapsedInput(t.toFixed(1));
  }

  function resetTimer() {
    setTimerRunning(false);
    setTimerElapsed(0);
    setElapsedInput('');
  }

  function clearForm() {
    resetTimer();
    setCorrect('0');
    setWrong('0');
    setResets('0');
    setDepart(false);
    setMetroOK(false);
    setHome(false);
    setNotes('');
    setToast('');
    setErrorMsg('');
  }

  function switchCase(id: number, isDraw = false) {
    if (timerRunning && !window.confirm('Đồng hồ đang chạy. Đổi đề sẽ dừng và xóa form hiện tại. Tiếp tục?')) {
      return false;
    }
    if (!Number.isInteger(id) || id < 1 || id > 36) return false;
    let nextDrawn = [...drawnCases];
    if (isDraw) {
      if (nextDrawn.length >= 36) nextDrawn = [];
      if (!nextDrawn.includes(id)) nextDrawn.push(id);
    }
    setCurrentCaseId(id);
    setDrawnCases(nextDrawn);
    clearForm();
    void syncTeamState(id, nextDrawn);
    return true;
  }

  function handleRandomCase() {
    const pool = R2_CASES.filter((c) => drawnCases.length >= 36 || !drawnCases.includes(c.id));
    const chosen = pool[Math.floor(Math.random() * pool.length)];
    if (chosen) switchCase(chosen.id, true);
  }

  function handleNewCycle() {
    if (!window.confirm('Xóa lịch sử bốc đề của chu kỳ? Nhật ký test vẫn được giữ trên máy chủ.')) return;
    setDrawnCases([]);
    void syncTeamState(currentCaseId, []);
  }

  async function handleSaveRun() {
    if (!scorePreview.valid || !scorePreview.timeOK || timerRunning) return;
    setSaving(true);
    setErrorMsg('');
    setToast('');
    try {
      const res = await apiRequest<{ run: TestRun }>('/api/runs', {
        method: 'POST',
        token,
        body: {
          caseId: currentCaseId,
          team: teamLabel.trim() || user.teamName,
          correct: Number(correct),
          wrong: Number(wrong),
          resets: Number(resets),
          elapsed: Number(elapsedInput),
          depart,
          metroOK,
          home,
          notes: notes.trim(),
        },
      });
      setRuns((prev) => [res.run, ...prev]);
      setToast(`Đã lưu lên máy chủ: Đề ${pad2(currentCaseId)} · ${res.run.score} điểm.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể lưu lượt test.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteRun(runId: string) {
    if (!window.confirm('Xóa lượt test này khỏi máy chủ?')) return;
    try {
      await apiRequest(`/api/runs/${encodeURIComponent(runId)}`, { method: 'DELETE', token });
      setRuns((prev) => prev.filter((r) => r.id !== runId));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể xóa lượt test.');
    }
  }

  async function handleClearAllRuns() {
    if (!window.confirm('Xóa toàn bộ nhật ký test của đội bạn trên máy chủ? Hãy xuất CSV trước nếu cần.')) return;
    try {
      await apiRequest('/api/runs', { method: 'DELETE', token });
      setRuns([]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể xóa nhật ký.');
    }
  }

  const remainingSeconds = Math.max(0, Math.ceil(150 - timerElapsed));
  const clockString = `${pad2(Math.floor(remainingSeconds / 60))}:${pad2(remainingSeconds % 60)}`;
  const clockPct = Math.max(0, ((150 - timerElapsed) / 150) * 100);

  const filteredCases = useMemo(() => {
    return R2_CASES.filter((c) => {
      const ls = runsByCase.get(c.id) || [];
      const pass = ls.some((x) => x.pass);
      return (
        filter === 'all' ||
        (filter === 'untested' && ls.length === 0) ||
        (filter === 'pass' && pass) ||
        (filter === 'notpass' && !pass)
      );
    });
  }, [filter, runsByCase]);

  return (
    <div className="max-w-[1392px] mx-auto px-4 py-5 space-y-4">
      {/* 4 KPI Cards */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 no-print">
        <div className="bg-white border border-[#dce3ed] rounded-xl px-4 py-3.5">
          <span className="text-xs text-[#657389] font-medium">Tổng số đề hợp lệ</span>
          <strong className="block text-2xl font-bold text-[#172338] font-mono-num mt-0.5">36</strong>
        </div>
        <div className="bg-white border border-[#dce3ed] rounded-xl px-4 py-3.5">
          <span className="text-xs text-[#657389] font-medium">Đề đã bốc trong chu kỳ</span>
          <strong className="block text-2xl font-bold text-[#172338] font-mono-num mt-0.5">
            {drawnCases.length}/36
          </strong>
        </div>
        <div className="bg-white border border-[#dce3ed] rounded-xl px-4 py-3.5">
          <span className="text-xs text-[#657389] font-medium">Đề đã đạt Pass</span>
          <strong className="block text-2xl font-bold text-[#172338] font-mono-num mt-0.5">
            {passedCasesCount}/36
          </strong>
          <div className="h-1.5 bg-[#dce5f0] rounded-full overflow-hidden mt-2">
            <div
              className="h-full bg-[#1256b7] transition-all duration-150"
              style={{ width: `${(passedCasesCount / 36) * 100}%` }}
            />
          </div>
        </div>
        <div className="bg-white border border-[#dce3ed] rounded-xl px-4 py-3.5">
          <span className="text-xs text-[#657389] font-medium">Lượt test đã lưu</span>
          <strong className="block text-2xl font-bold text-[#172338] font-mono-num mt-0.5">
            {loadingRuns ? '…' : runs.length}
          </strong>
        </div>
      </section>

      {/* Main 2-Column Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.8fr)_minmax(320px,1fr)] gap-4 items-start">
        {/* Left: Field Map & Case Generator */}
        <section className="bg-white border border-[#dce3ed] rounded-xl p-4 sm:p-5 min-w-0 print-only-full">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <div className="text-xs text-[#657389]">Kịch bản hiện tại</div>
              <h2 className="font-display text-xl font-bold text-[#172338]">
                Đề {pad2(activeCase.id)} / 36
              </h2>
            </div>
            <span className="inline-block rounded bg-[#edf0f5] text-[#55657b] text-[11px] font-bold px-2 py-1 whitespace-nowrap">
              {activeCase.cycle}
            </span>
          </div>

          <div className="flex items-center gap-2 flex-wrap my-3.5 no-print">
            <button
              type="button"
              onClick={handleRandomCase}
              className="px-3.5 py-2 rounded-lg bg-[#1256b7] hover:bg-[#0e4596] text-white text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              ↻ Bốc đề ngẫu nhiên
            </button>
            <button
              type="button"
              onClick={() => switchCase(currentCaseId - 1)}
              disabled={currentCaseId === 1}
              title="Đề trước"
              className="px-3 py-2 rounded-lg border border-[#dce3ed] bg-white hover:border-[#1256b7] text-sm font-bold disabled:opacity-45 cursor-pointer"
            >
              ‹
            </button>
            <select
              aria-label="Chọn đề"
              value={currentCaseId}
              onChange={(e) => switchCase(Number(e.target.value))}
              className="flex-1 min-w-[120px] px-3 py-2 rounded-lg border border-[#dce3ed] bg-white text-sm font-medium"
            >
              {R2_CASES.map((c) => (
                <option key={c.id} value={c.id}>
                  Đề {pad2(c.id)}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => switchCase(currentCaseId + 1)}
              disabled={currentCaseId === 36}
              title="Đề tiếp"
              className="px-3 py-2 rounded-lg border border-[#dce3ed] bg-white hover:border-[#1256b7] text-sm font-bold disabled:opacity-45 cursor-pointer"
            >
              ›
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              title="In đề hiện tại"
              className="px-3.5 py-2 rounded-lg border border-[#dce3ed] bg-white hover:border-[#1256b7] text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              In đề
            </button>
          </div>

          <div className="flex items-center justify-between gap-3 flex-wrap mb-3 no-print">
            <span className="text-xs text-[#657389]">
              {drawnCases.length >= 36
                ? 'Đã hết chu kỳ 36 đề. Bốc tiếp sẽ bắt đầu chu kỳ mới.'
                : 'Bốc không trùng trong một chu kỳ (chọn tay không tính vào lượt bốc).'}
            </span>
            <button
              type="button"
              onClick={handleNewCycle}
              className="px-2.5 py-1.5 rounded-lg border border-[#dce3ed] bg-white hover:border-[#1256b7] text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              Bốc lại từ đầu
            </button>
          </div>

          {/* Interactive SVG Map */}
          <svg
            className="w-full block rounded-lg overflow-hidden bg-white border border-[#dce3ed] print-map"
            viewBox="0 0 1375 687"
            role="img"
            aria-label="Sa bàn R2 và màu khối cần đặt"
          >
            <image href="/assets/sa-ban-r2.jpg" width="1375" height="687" />
            {activeCase.p.map((v, i) =>
              MARKER_POSITIONS[i].map(([x, y], j) => {
                const colorIdx = j === 1 ? i : v;
                const fixed = j === 1;
                return (
                  <g key={`${i}-${j}`}>
                    <rect
                      x={x - 12}
                      y={y - 12}
                      width={24}
                      height={24}
                      rx={2.5}
                      fill={COLOR_HEX[colorIdx]}
                      stroke={fixed ? '#172338' : '#ffffff'}
                      strokeWidth={3}
                    />
                    <text
                      x={x}
                      y={y + 4.5}
                      textAnchor="middle"
                      fontSize={13}
                      fontWeight={800}
                      fill={colorIdx === 1 ? '#3b3000' : '#ffffff'}
                    >
                      {COLOR_SHORT[colorIdx]}
                    </text>
                  </g>
                );
              }),
            )}
            <g>
              <rect
                x={METRO_MARKER_POS[0] - 12}
                y={METRO_MARKER_POS[1] - 12}
                width={24}
                height={24}
                rx={2.5}
                fill={COLOR_HEX[activeCase.m]}
                stroke="#ffffff"
                strokeWidth={3}
              />
              <text
                x={METRO_MARKER_POS[0]}
                y={METRO_MARKER_POS[1] + 4.5}
                textAnchor="middle"
                fontSize={13}
                fontWeight={800}
                fill={activeCase.m === 1 ? '#3b3000' : '#ffffff'}
              >
                {COLOR_SHORT[activeCase.m]}
              </text>
            </g>
          </svg>

          <div className="flex flex-wrap gap-x-4 gap-y-1 my-2.5 text-xs text-[#657389]">
            <span>Viền trắng: cặp khối ngẫu nhiên</span>
            <span aria-hidden="true">·</span>
            <span>Viền đen: khối giữa cố định</span>
            <span aria-hidden="true">·</span>
            <span>Ô bên phải: màu chỉ định Metro</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-3">
            {activeCase.p.map((v, i) => (
              <div
                key={i}
                className="px-3 py-2 border border-[#dce3ed] rounded-lg flex items-center justify-between gap-2"
              >
                <span className="flex items-center gap-2 text-sm font-bold text-[#172338]">
                  <ColorSwatch colorIndex={i} />
                  <span>{COLOR_NAMES[i]}</span>
                </span>
                <span className="flex items-center gap-1">
                  <CubeBadge colorIndex={v} />
                  <CubeBadge colorIndex={i} />
                  <CubeBadge colorIndex={v} />
                </span>
              </div>
            ))}
          </div>

          <div className="bg-[#eaf2ff] rounded-lg px-3.5 py-2.5 mt-2.5 flex items-center justify-between gap-3">
            <div>
              <div className="text-sm font-bold text-[#172338]">Chỉ định Metro</div>
              <div className="text-xs text-[#4e5d73]">
                Đón khối giữa tại địa danh {COLOR_NAMES[activeCase.m].toLowerCase()} về ga.
              </div>
            </div>
            <CubeBadge colorIndex={activeCase.m} />
          </div>

          <p className="text-xs text-[#657389] mt-2.5">
            Hình sa bàn màu lấy từ tài liệu thể lệ ban đầu, các ô đặt khối dùng để hướng dẫn bố trí, không thay thế kích thước sa bàn thật.
          </p>
        </section>

        {/* Right: Timer & Run Submission Panel */}
        <section className="bg-white border border-[#dce3ed] rounded-xl p-4 sm:p-5 space-y-3.5 no-print">
          <div>
            <h2 className="font-display text-lg font-bold text-[#172338]">Kiểm thử lượt chạy</h2>
            <p className="text-xs text-[#657389]">Giới hạn 150 giây · tối đa 380 điểm cơ bản</p>
          </div>

          <div className="text-center bg-[#f1f5fb] rounded-xl p-3.5">
            <div className="text-[11px] font-semibold tracking-wider uppercase text-[#657389]">
              Thời gian còn lại
            </div>
            <div
              className={`font-mono-num text-5xl font-bold tracking-tight leading-tight mt-1 ${
                remainingSeconds <= 15 ? 'text-[#c32840]' : 'text-[#172338]'
              }`}
            >
              {clockString}
            </div>
            <div className="h-1.5 bg-[#dce5f0] rounded-full overflow-hidden mt-3">
              <div
                className="h-full bg-[#1256b7] transition-all duration-150"
                style={{ width: `${clockPct}%` }}
              />
            </div>
            <div className="flex items-center justify-center gap-2 mt-3">
              <button
                type="button"
                onClick={startTimer}
                disabled={timerRunning}
                className="px-3.5 py-2 rounded-lg bg-[#1256b7] hover:bg-[#0e4596] text-white text-sm font-semibold disabled:opacity-45 cursor-pointer"
              >
                Bắt đầu
              </button>
              <button
                type="button"
                onClick={stopTimer}
                disabled={!timerRunning}
                className="px-3.5 py-2 rounded-lg border border-[#dce3ed] bg-white hover:border-[#1256b7] text-sm font-semibold disabled:opacity-45 cursor-pointer"
              >
                Dừng
              </button>
              <button
                type="button"
                onClick={resetTimer}
                className="px-3.5 py-2 rounded-lg border border-[#dce3ed] bg-white hover:border-[#1256b7] text-sm font-semibold cursor-pointer"
              >
                Đặt lại
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="col-span-2 grid gap-1 text-xs font-semibold text-[#657389]">
              <span>Đội / robot (hiển thị trên lượt chạy)</span>
              <input
                type="text"
                maxLength={80}
                value={teamLabel}
                onChange={(e) => setTeamLabel(e.target.value)}
                placeholder="Ví dụ: F-Cyber"
                className="w-full px-3 py-2 rounded-lg border border-[#dce3ed] bg-white text-sm text-[#172338] font-normal"
              />
            </label>

            <label className="grid gap-1 text-xs font-semibold text-[#657389]">
              <span>Số khối đúng màu (0–8)</span>
              <input
                type="number"
                min={0}
                max={8}
                step={1}
                value={correct}
                onChange={(e) => setCorrect(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#dce3ed] bg-white text-sm text-[#172338] font-mono-num"
              />
            </label>

            <label className="grid gap-1 text-xs font-semibold text-[#657389]">
              <span>Số khối sai màu (0–8)</span>
              <input
                type="number"
                min={0}
                max={8}
                step={1}
                value={wrong}
                onChange={(e) => setWrong(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#dce3ed] bg-white text-sm text-[#172338] font-mono-num"
              />
            </label>

            <label className="grid gap-1 text-xs font-semibold text-[#657389]">
              <span>Số lần Reset (0–5)</span>
              <input
                type="number"
                min={0}
                max={5}
                step={1}
                value={resets}
                onChange={(e) => setResets(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#dce3ed] bg-white text-sm text-[#172338] font-mono-num"
              />
            </label>

            <label className="grid gap-1 text-xs font-semibold text-[#657389]">
              <span>Thời gian (giây)</span>
              <input
                type="number"
                min={0}
                max={150}
                step={0.1}
                value={elapsedInput}
                onChange={(e) => setElapsedInput(e.target.value)}
                placeholder="Tự ghi khi dừng"
                className="w-full px-3 py-2 rounded-lg border border-[#dce3ed] bg-white text-sm text-[#172338] font-mono-num"
              />
            </label>
          </div>

          <div className="flex flex-wrap gap-3.5 text-sm text-[#172338]">
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={depart}
                onChange={(e) => setDepart(e.target.checked)}
                className="w-4 h-4 accent-[#1256b7]"
              />
              <span>Xuất phát</span>
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={metroOK}
                onChange={(e) => setMetroOK(e.target.checked)}
                className="w-4 h-4 accent-[#1256b7]"
              />
              <span>Metro đúng</span>
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={home}
                onChange={(e) => setHome(e.target.checked)}
                className="w-4 h-4 accent-[#1256b7]"
              />
              <span>Về đích</span>
            </label>
          </div>

          <label className="grid gap-1 text-xs font-semibold text-[#657389]">
            <span>Ghi chú lỗi / cải tiến</span>
            <textarea
              rows={2}
              maxLength={500}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Mất line, sai màu, trượt khối…"
              className="w-full px-3 py-2 rounded-lg border border-[#dce3ed] bg-white text-sm text-[#172338] font-normal"
            />
          </label>

          <div className="flex items-center justify-between gap-3 pt-3 border-t border-[#dce3ed]">
            <div>
              <div className="text-xs text-[#657389]">Điểm cơ bản dự kiến</div>
              <div className="text-sm text-[#172338]">
                <strong className="text-2xl font-bold font-mono-num">
                  {scorePreview.valid ? scorePreview.score : '—'}
                </strong>{' '}
                / 380
              </div>
            </div>
            <span
              className={`inline-block rounded text-[11px] font-extrabold px-2.5 py-1 whitespace-nowrap ${
                scorePreview.pass
                  ? 'bg-[#e1f6ea] text-[#087a51]'
                  : scorePreview.valid && scorePreview.timeOK
                    ? 'bg-[#fee9eb] text-[#a21b38]'
                    : 'bg-[#edf0f5] text-[#55657b]'
              }`}
            >
              {scorePreview.pass
                ? 'PASS'
                : scorePreview.valid && scorePreview.timeOK
                  ? 'FAIL'
                  : 'CHƯA ĐÁNH GIÁ'}
            </span>
          </div>

          {(!scorePreview.valid || !scorePreview.timeOK) && (
            <p className={`text-xs ${!scorePreview.valid ? 'text-[#b4233b]' : 'text-[#657389]'}`}>
              {!scorePreview.valid
                ? 'Số khối đúng + sai không được vượt 8; số Reset từ 0 đến 5.'
                : 'Nhập thời gian 0–150 giây hoặc sử dụng đồng hồ.'}
            </p>
          )}

          {errorMsg && <p className="text-xs font-semibold text-[#a21b38]">{errorMsg}</p>}
          {toast && <p className="text-xs font-semibold text-[#087a51]">{toast}</p>}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleSaveRun}
              disabled={!scorePreview.valid || !scorePreview.timeOK || timerRunning || saving}
              className="flex-1 py-2.5 px-4 rounded-lg bg-[#1256b7] hover:bg-[#0e4596] text-white text-sm font-semibold disabled:opacity-45 cursor-pointer"
            >
              {saving ? 'Đang lưu...' : 'Lưu kết quả test'}
            </button>
            <button
              type="button"
              onClick={clearForm}
              className="py-2.5 px-3.5 rounded-lg border border-[#dce3ed] bg-white hover:border-[#1256b7] text-sm font-semibold cursor-pointer"
            >
              Xóa form
            </button>
          </div>

          <p className="text-xs text-[#657389]">
            Pass = 380 điểm, 0 reset và thời gian không quá 150 giây. Mọi lượt test được lưu trực tiếp lên máy chủ để Ban Tổ Chức theo dõi.
          </p>
        </section>
      </div>

      {/* 36-Case Matrix */}
      <section className="bg-white border border-[#dce3ed] rounded-xl p-4 sm:p-5 no-print">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <h2 className="font-display text-lg font-bold text-[#172338]">Ma trận 36 đề</h2>
            <p className="text-xs text-[#657389]">Mỗi cột màu là màu của cặp khối ở địa danh đó.</p>
          </div>
          <div className="flex items-center gap-2">
            <select
              aria-label="Lọc đề"
              value={filter}
              onChange={(e) => setFilter(e.target.value as MatrixFilter)}
              className="px-3 py-2 rounded-lg border border-[#dce3ed] bg-white text-sm"
            >
              <option value="all">Tất cả</option>
              <option value="untested">Chưa test</option>
              <option value="notpass">Chưa Pass</option>
              <option value="pass">Đã Pass</option>
            </select>
            <button
              type="button"
              onClick={() =>
                downloadCsv('R2_36_de.csv', [
                  ['Đề', 'Cặp tại Đỏ', 'Cặp tại Vàng', 'Cặp tại Xanh lá', 'Cặp tại Xanh dương', 'Metro', 'Dạng chu trình'],
                  ...R2_CASES.map((c) => [
                    pad2(c.id),
                    ...c.p.map((v) => COLOR_NAMES[v]),
                    COLOR_NAMES[c.m],
                    c.cycle,
                  ]),
                ])
              }
              className="px-3.5 py-2 rounded-lg border border-[#dce3ed] bg-white hover:border-[#1256b7] text-sm font-semibold whitespace-nowrap cursor-pointer"
            >
              CSV bộ đề
            </button>
          </div>
        </div>

        <div className="overflow-auto max-h-[430px] mt-3">
          <table className="w-full border-collapse whitespace-nowrap text-left text-[13px]">
            <thead>
              <tr className="text-xs text-[#657389] bg-[#f4f6fa]">
                <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Đề</th>
                <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Địa danh Đỏ</th>
                <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Địa danh Vàng</th>
                <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Địa danh Lá</th>
                <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Địa danh Dương</th>
                <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Metro</th>
                <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Lượt test</th>
                <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Điểm tốt nhất</th>
                <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Trạng thái</th>
              </tr>
            </thead>
            <tbody>
              {filteredCases.length === 0 ? (
                <tr>
                  <td colSpan={9} className="p-4 text-[#657389]">
                    Không có đề phù hợp.
                  </td>
                </tr>
              ) : (
                filteredCases.map((c) => {
                  const ls = runsByCase.get(c.id) || [];
                  const pass = ls.some((x) => x.pass);
                  const isActive = c.id === currentCaseId;
                  return (
                    <tr
                      key={c.id}
                      className={isActive ? 'bg-[#eaf2ff]' : 'hover:bg-[#f8fafc]'}
                    >
                      <td className="p-2.5 border-b border-[#dce3ed]">
                        <button
                          type="button"
                          onClick={() => {
                            if (switchCase(c.id)) {
                              window.scrollTo({ top: 0, behavior: 'smooth' });
                            }
                          }}
                          className="text-[#1256b7] font-extrabold font-mono-num hover:underline cursor-pointer"
                        >
                          {pad2(c.id)}
                        </button>
                      </td>
                      {c.p.map((v, idx) => (
                        <td key={idx} className="p-2.5 border-b border-[#dce3ed]">
                          <CubeBadge colorIndex={v} />
                        </td>
                      ))}
                      <td className="p-2.5 border-b border-[#dce3ed]">
                        <CubeBadge colorIndex={c.m} />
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
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Team Run Logs */}
      <section className="bg-white border border-[#dce3ed] rounded-xl p-4 sm:p-5 no-print">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <h2 className="font-display text-lg font-bold text-[#172338]">Nhật ký kiểm thử của đội</h2>
            <p className="text-xs text-[#657389]">
              Lưu đồng bộ trên máy chủ; xuất CSV để sao lưu hoặc nộp báo cáo.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                downloadCsv('R2_ket_qua_test.csv', [
                  [
                    'Ngày giờ',
                    'Đội / robot',
                    'Đề',
                    'Cặp tại Đỏ',
                    'Cặp tại Vàng',
                    'Cặp tại Xanh lá',
                    'Cặp tại Xanh dương',
                    'Metro chỉ định',
                    'Đúng',
                    'Sai',
                    'Xuất phát',
                    'Metro đạt',
                    'Về đích',
                    'Reset',
                    'Thời gian (giây)',
                    'Điểm',
                    'Kết quả',
                    'Ghi chú',
                  ],
                  ...runs.map((l) => {
                    const c = R2_CASES[l.caseId - 1];
                    return [
                      l.at,
                      l.team,
                      pad2(l.caseId),
                      ...c.p.map((v) => COLOR_NAMES[v]),
                      COLOR_NAMES[c.m],
                      l.correct,
                      l.wrong,
                      Number(l.depart),
                      Number(l.metroOK),
                      Number(l.home),
                      l.resets,
                      l.elapsed,
                      l.score,
                      l.pass ? 'PASS' : 'FAIL',
                      l.notes,
                    ];
                  }),
                ])
              }
              className="px-3.5 py-2 rounded-lg border border-[#dce3ed] bg-white hover:border-[#1256b7] text-sm font-semibold whitespace-nowrap cursor-pointer"
            >
              Xuất CSV kết quả
            </button>
            <button
              type="button"
              onClick={handleClearAllRuns}
              disabled={runs.length === 0}
              className="px-3.5 py-2 rounded-lg border border-[#dce3ed] bg-white hover:border-[#a21b38] text-[#a21b38] text-sm font-semibold whitespace-nowrap disabled:opacity-45 cursor-pointer"
            >
              Xóa nhật ký
            </button>
          </div>
        </div>

        <div className="overflow-auto max-h-[430px] mt-3">
          <table className="w-full border-collapse whitespace-nowrap text-left text-[13px]">
            <thead>
              <tr className="text-xs text-[#657389] bg-[#f4f6fa]">
                <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Ngày giờ</th>
                <th className="p-2.5 sticky top-0 bg-[#f4f6fa] border-b border-[#dce3ed]">Đội / robot</th>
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
              {runs.length === 0 ? (
                <tr>
                  <td colSpan={12} className="p-4 text-[#657389]">
                    {loadingRuns
                      ? 'Đang tải nhật ký từ máy chủ...'
                      : 'Chưa có lượt test. Chọn đề và lưu kết quả đầu tiên.'}
                  </td>
                </tr>
              ) : (
                runs.map((l) => (
                  <tr key={l.id} className="hover:bg-[#f8fafc]">
                    <td className="p-2.5 border-b border-[#dce3ed] font-mono-num text-xs">
                      {new Date(l.at).toLocaleString('vi-VN')}
                    </td>
                    <td className="p-2.5 border-b border-[#dce3ed] font-medium">{l.team || '—'}</td>
                    <td className="p-2.5 border-b border-[#dce3ed] font-mono-num font-bold">
                      {pad2(l.caseId)}
                    </td>
                    <td className="p-2.5 border-b border-[#dce3ed] font-mono-num">{l.correct}</td>
                    <td className="p-2.5 border-b border-[#dce3ed] font-mono-num">{l.wrong}</td>
                    <td className="p-2.5 border-b border-[#dce3ed]">{l.metroOK ? 'Có' : 'Không'}</td>
                    <td className="p-2.5 border-b border-[#dce3ed] font-mono-num">{l.resets}</td>
                    <td className="p-2.5 border-b border-[#dce3ed] font-mono-num">{l.elapsed}</td>
                    <td className="p-2.5 border-b border-[#dce3ed] font-mono-num font-bold">{l.score}</td>
                    <td className="p-2.5 border-b border-[#dce3ed]">
                      <span
                        className={`inline-block rounded text-[11px] font-extrabold px-2 py-0.5 ${
                          l.pass ? 'bg-[#e1f6ea] text-[#087a51]' : 'bg-[#fee9eb] text-[#a21b38]'
                        }`}
                      >
                        {l.pass ? 'PASS' : 'FAIL'}
                      </span>
                    </td>
                    <td className="p-2.5 border-b border-[#dce3ed] max-w-[260px] truncate" title={l.notes}>
                      {l.notes || '—'}
                    </td>
                    <td className="p-2.5 border-b border-[#dce3ed]">
                      <button
                        type="button"
                        onClick={() => handleDeleteRun(l.id)}
                        className="px-2.5 py-1 rounded-md border border-[#dce3ed] bg-white hover:border-[#a21b38] text-[#a21b38] text-xs font-semibold cursor-pointer"
                      >
                        Xóa
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <footer className="text-xs text-[#657389] pt-1 pb-4 no-print">
        Căn cứ Quyết định 1619/QĐ-BTCCT ngày 26/11/2026, Phụ lục 02, trang 15–19 của PDF. Bốn cặp màu khác địa danh và không trùng nhau; 9 hoán vị × 4 màu Metro = 36 đề. Dữ liệu tài khoản và kết quả kiểm thử được lưu đồng bộ trên máy chủ.
      </footer>
    </div>
  );
}

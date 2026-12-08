import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import express, { type NextFunction, type Request, type Response } from 'express';

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';
const SESSION_SECRET = process.env.SESSION_SECRET?.trim() || crypto.randomBytes(32).toString('hex');
const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const DATA_DIR = path.resolve(process.cwd(), process.env.DATA_DIR?.trim() || 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const DB_PATH = path.join(DATA_DIR, 'r2_lab.db');

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    team_name TEXT NOT NULL,
    organization TEXT NOT NULL DEFAULT '',
    role TEXT NOT NULL CHECK(role IN ('team', 'admin')),
    password_hash TEXT NOT NULL,
    current_case INTEGER NOT NULL DEFAULT 1,
    drawn_cases TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    last_active_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS test_runs (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    team_label TEXT NOT NULL,
    case_id INTEGER NOT NULL CHECK(case_id >= 1 AND case_id <= 36),
    correct INTEGER NOT NULL CHECK(correct >= 0 AND correct <= 8),
    wrong INTEGER NOT NULL CHECK(wrong >= 0 AND wrong <= 8),
    resets INTEGER NOT NULL CHECK(resets >= 0 AND resets <= 5),
    elapsed REAL NOT NULL CHECK(elapsed >= 0 AND elapsed <= 150),
    depart INTEGER NOT NULL CHECK(depart IN (0, 1)),
    metro_ok INTEGER NOT NULL CHECK(metro_ok IN (0, 1)),
    home INTEGER NOT NULL CHECK(home IN (0, 1)),
    score INTEGER NOT NULL,
    pass INTEGER NOT NULL CHECK(pass IN (0, 1)),
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_test_runs_user_created ON test_runs(user_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_test_runs_case ON test_runs(case_id);
  CREATE INDEX IF NOT EXISTS idx_test_runs_created ON test_runs(created_at DESC);
`);

interface UserRow {
  id: string;
  username: string;
  team_name: string;
  organization: string;
  role: 'team' | 'admin';
  password_hash: string;
  current_case: number;
  drawn_cases: string;
  created_at: string;
  last_active_at: string;
}

interface RunRow {
  id: string;
  user_id: string;
  team_label: string;
  case_id: number;
  correct: number;
  wrong: number;
  resets: number;
  elapsed: number;
  depart: number;
  metro_ok: number;
  home: number;
  score: number;
  pass: number;
  notes: string;
  created_at: string;
}

interface AuthedRequest extends Request {
  authUser?: UserRow;
}

function hashPassword(password: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16).toString('hex');
    crypto.scrypt(password, salt, 64, (err, derivedKey) => {
      if (err) reject(err);
      else resolve(`${salt}:${derivedKey.toString('hex')}`);
    });
  });
}

function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const parts = storedHash.split(':');
    if (parts.length !== 2) {
      resolve(false);
      return;
    }
    const [salt, keyHex] = parts;
    const expected = Buffer.from(keyHex, 'hex');
    crypto.scrypt(password, salt, 64, (err, derivedKey) => {
      if (err) {
        reject(err);
        return;
      }
      if (derivedKey.length !== expected.length) {
        resolve(false);
        return;
      }
      resolve(crypto.timingSafeEqual(derivedKey, expected));
    });
  });
}

function constantTimeStringEqual(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function signToken(user: UserRow): string {
  const payload = {
    sub: user.id,
    role: user.role,
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyToken(token: string): { sub: string; role: 'team' | 'admin'; exp: number } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  if (!constantTimeStringEqual(sig, expectedSig)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (
      !payload ||
      typeof payload.sub !== 'string' ||
      (payload.role !== 'team' && payload.role !== 'admin') ||
      typeof payload.exp !== 'number' ||
      payload.exp < Date.now()
    ) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

function parseDrawnCases(raw: string): number[] {
  try {
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    const unique = new Set<number>();
    for (const item of arr) {
      if (Number.isInteger(item) && item >= 1 && item <= 36) {
        unique.add(item);
      }
    }
    return Array.from(unique).slice(0, 36);
  } catch {
    return [];
  }
}

function serializeUser(row: UserRow) {
  return {
    id: row.id,
    username: row.username,
    teamName: row.team_name,
    organization: row.organization,
    role: row.role,
    currentCase: row.current_case,
    drawnCases: parseDrawnCases(row.drawn_cases),
    createdAt: row.created_at,
    lastActiveAt: row.last_active_at,
  };
}

function serializeRun(row: RunRow) {
  return {
    id: row.id,
    userId: row.user_id,
    team: row.team_label,
    caseId: row.case_id,
    correct: row.correct,
    wrong: row.wrong,
    resets: row.resets,
    elapsed: row.elapsed,
    depart: row.depart === 1,
    metroOK: row.metro_ok === 1,
    home: row.home === 1,
    score: row.score,
    pass: row.pass === 1,
    notes: row.notes,
    at: row.created_at,
  };
}

function getEnvAdminPasscode(): string {
  return process.env.ADMIN_PASSCODE?.trim() || '';
}

function isAdminConfigured(): boolean {
  if (getEnvAdminPasscode().length > 0) return true;
  const row = db
    .prepare("SELECT value FROM app_settings WHERE key = 'admin_password_hash'")
    .get() as { value: string } | undefined;
  return Boolean(row?.value);
}

function ensureAdminUserRecord(): UserRow {
  const existing = db
    .prepare("SELECT * FROM users WHERE role = 'admin' ORDER BY created_at ASC LIMIT 1")
    .get() as UserRow | undefined;
  if (existing) return existing;

  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO users (id, username, team_name, organization, role, password_hash, current_case, drawn_cases, created_at, last_active_at)
     VALUES (?, 'admin', 'Ban Tổ Chức · Robotics Huế 2026', 'BTC R2 Huế 2026', 'admin', 'env-or-settings-managed', 1, '[]', ?, ?)`,
  ).run(id, now, now);

  return db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Vui lòng đăng nhập để tiếp tục.' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  const claims = verifyToken(token);
  if (!claims) {
    res.status(401).json({ error: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.' });
    return;
  }
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(claims.sub) as UserRow | undefined;
  if (!user || user.role !== claims.role) {
    res.status(401).json({ error: 'Tài khoản không tồn tại hoặc đã bị thu hồi.' });
    return;
  }
  req.authUser = user;
  next();
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  requireAuth(req, res, () => {
    if (req.authUser?.role !== 'admin') {
      res.status(403).json({ error: 'Chỉ Ban Tổ Chức / Quản trị viên mới có quyền truy cập.' });
      return;
    }
    next();
  });
}

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '100kb' }));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, mode: 'connected' });
});

app.get('/api/auth/status', (_req, res) => {
  res.json({
    adminConfigured: isAdminConfigured(),
    hasEnvAdminPasscode: getEnvAdminPasscode().length > 0,
  });
});

app.post('/api/auth/register', async (req, res) => {
  try {
    const rawUsername = typeof req.body?.username === 'string' ? req.body.username.trim().toLowerCase() : '';
    const teamName = typeof req.body?.teamName === 'string' ? req.body.teamName.trim() : '';
    const organization = typeof req.body?.organization === 'string' ? req.body.organization.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!/^[a-z0-9._-]{3,32}$/.test(rawUsername)) {
      res.status(400).json({ error: 'Tên đăng nhập gồm 3–32 ký tự chữ thường, số, dấu chấm, gạch dưới hoặc gạch ngang.' });
      return;
    }
    if (rawUsername === 'admin') {
      res.status(400).json({ error: 'Tên đăng nhập "admin" được dành riêng cho Ban Tổ Chức.' });
      return;
    }
    if (teamName.length < 2 || teamName.length > 80) {
      res.status(400).json({ error: 'Tên đội / robot phải từ 2 đến 80 ký tự.' });
      return;
    }
    if (organization.length > 100) {
      res.status(400).json({ error: 'Tên trường / đơn vị tối đa 100 ký tự.' });
      return;
    }
    if (password.length < 6 || password.length > 128) {
      res.status(400).json({ error: 'Mật khẩu phải từ 6 đến 128 ký tự.' });
      return;
    }

    const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(rawUsername);
    if (existing) {
      res.status(409).json({ error: 'Tên đăng nhập này đã được sử dụng.' });
      return;
    }

    const passwordHash = await hashPassword(password);
    const id = crypto.randomUUID();
    const now = new Date().toISOString();

    db.prepare(
      `INSERT INTO users (id, username, team_name, organization, role, password_hash, current_case, drawn_cases, created_at, last_active_at)
       VALUES (?, ?, ?, ?, 'team', ?, 1, '[]', ?, ?)`,
    ).run(id, rawUsername, teamName, organization, passwordHash, now, now);

    const created = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow;
    const token = signToken(created);
    res.status(201).json({ token, user: serializeUser(created) });
  } catch (err) {
    console.error('Register error:', err);
    res.status(500).json({ error: 'Không thể đăng ký tài khoản lúc này.' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const rawUsername = typeof req.body?.username === 'string' ? req.body.username.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!rawUsername || !password) {
      res.status(400).json({ error: 'Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu.' });
      return;
    }

    const user = db.prepare("SELECT * FROM users WHERE username = ? AND role = 'team'").get(rawUsername) as
      | UserRow
      | undefined;
    if (!user) {
      res.status(401).json({ error: 'Sai tên đăng nhập hoặc mật khẩu.' });
      return;
    }

    const valid = await verifyPassword(password, user.password_hash);
    if (!valid) {
      res.status(401).json({ error: 'Sai tên đăng nhập hoặc mật khẩu.' });
      return;
    }

    const now = new Date().toISOString();
    db.prepare('UPDATE users SET last_active_at = ? WHERE id = ?').run(now, user.id);
    user.last_active_at = now;

    const token = signToken(user);
    res.json({ token, user: serializeUser(user) });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Không thể đăng nhập lúc này.' });
  }
});

app.post('/api/auth/admin/setup', async (req, res) => {
  try {
    if (getEnvAdminPasscode().length > 0) {
      res.status(409).json({ error: 'Mã quản trị đã được cấu hình trên máy chủ.' });
      return;
    }

    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (password.length < 6 || password.length > 128) {
      res.status(400).json({ error: 'Mật khẩu quản trị phải từ 6 đến 128 ký tự.' });
      return;
    }

    const passwordHash = await hashPassword(password);
    const claimTx = db.transaction(() => {
      const existing = db
        .prepare("SELECT value FROM app_settings WHERE key = 'admin_password_hash'")
        .get() as { value: string } | undefined;
      if (existing) {
        return false;
      }
      db.prepare("INSERT INTO app_settings (key, value) VALUES ('admin_password_hash', ?)").run(passwordHash);
      return true;
    });

    const claimed = claimTx();
    if (!claimed) {
      res.status(409).json({ error: 'Mật khẩu quản trị đã được thiết lập trước đó.' });
      return;
    }

    const adminUser = ensureAdminUserRecord();
    const now = new Date().toISOString();
    db.prepare('UPDATE users SET last_active_at = ? WHERE id = ?').run(now, adminUser.id);
    adminUser.last_active_at = now;

    const token = signToken(adminUser);
    res.status(201).json({ token, user: serializeUser(adminUser) });
  } catch (err) {
    console.error('Admin setup error:', err);
    res.status(500).json({ error: 'Không thể thiết lập mật khẩu quản trị.' });
  }
});

app.post('/api/auth/admin/login', async (req, res) => {
  try {
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!password) {
      res.status(400).json({ error: 'Vui lòng nhập mật khẩu quản trị.' });
      return;
    }

    const envPasscode = getEnvAdminPasscode();
    let valid = false;

    if (envPasscode.length > 0) {
      valid = constantTimeStringEqual(password, envPasscode);
    } else {
      const row = db
        .prepare("SELECT value FROM app_settings WHERE key = 'admin_password_hash'")
        .get() as { value: string } | undefined;
      if (!row?.value) {
        res.status(400).json({ error: 'Chưa thiết lập mật khẩu quản trị. Hãy thiết lập lần đầu.' });
        return;
      }
      valid = await verifyPassword(password, row.value);
    }

    if (!valid) {
      res.status(401).json({ error: 'Mật khẩu quản trị không chính xác.' });
      return;
    }

    const adminUser = ensureAdminUserRecord();
    const now = new Date().toISOString();
    db.prepare('UPDATE users SET last_active_at = ? WHERE id = ?').run(now, adminUser.id);
    adminUser.last_active_at = now;

    const token = signToken(adminUser);
    res.json({ token, user: serializeUser(adminUser) });
  } catch (err) {
    console.error('Admin login error:', err);
    res.status(500).json({ error: 'Không thể đăng nhập quản trị.' });
  }
});

app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
  res.json({ user: serializeUser(req.authUser!) });
});

app.put('/api/team/state', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const currentCase = Number.isInteger(req.body?.currentCase)
    ? Math.min(36, Math.max(1, req.body.currentCase))
    : user.current_case;

  let drawnCases = parseDrawnCases(user.drawn_cases);
  if (Array.isArray(req.body?.drawnCases)) {
    const clean = new Set<number>();
    for (const item of req.body.drawnCases) {
      if (Number.isInteger(item) && item >= 1 && item <= 36) {
        clean.add(item);
      }
    }
    drawnCases = Array.from(clean).slice(0, 36);
  }

  let teamName = user.team_name;
  if (typeof req.body?.teamName === 'string') {
    const trimmed = req.body.teamName.trim();
    if (trimmed.length >= 2 && trimmed.length <= 80) {
      teamName = trimmed;
    }
  }

  let organization = user.organization;
  if (typeof req.body?.organization === 'string') {
    const trimmed = req.body.organization.trim();
    if (trimmed.length <= 100) {
      organization = trimmed;
    }
  }

  const now = new Date().toISOString();
  db.prepare(
    `UPDATE users
     SET current_case = ?, drawn_cases = ?, team_name = ?, organization = ?, last_active_at = ?
     WHERE id = ?`,
  ).run(currentCase, JSON.stringify(drawnCases), teamName, organization, now, user.id);

  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as UserRow;
  res.json({ user: serializeUser(updated) });
});

app.get('/api/runs', requireAuth, (req: AuthedRequest, res) => {
  const rows = db
    .prepare('SELECT * FROM test_runs WHERE user_id = ? ORDER BY created_at DESC LIMIT 500')
    .all(req.authUser!.id) as RunRow[];
  res.json({ runs: rows.map(serializeRun) });
});

app.post('/api/runs', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const caseId = Number(req.body?.caseId);
  const correct = Number(req.body?.correct);
  const wrong = Number(req.body?.wrong);
  const resets = Number(req.body?.resets);
  const elapsed = Number(req.body?.elapsed);
  const depart = Boolean(req.body?.depart);
  const metroOK = Boolean(req.body?.metroOK);
  const home = Boolean(req.body?.home);
  const rawTeamLabel = typeof req.body?.team === 'string' ? req.body.team.trim() : '';
  const teamLabel = (rawTeamLabel || user.team_name).slice(0, 80);
  const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim().slice(0, 500) : '';

  if (
    !Number.isInteger(caseId) ||
    caseId < 1 ||
    caseId > 36 ||
    !Number.isInteger(correct) ||
    !Number.isInteger(wrong) ||
    !Number.isInteger(resets) ||
    correct < 0 ||
    wrong < 0 ||
    correct + wrong > 8 ||
    resets < 0 ||
    resets > 5 ||
    !Number.isFinite(elapsed) ||
    elapsed < 0 ||
    elapsed > 150
  ) {
    res.status(400).json({ error: 'Thông số chấm điểm hoặc thời gian không hợp lệ.' });
    return;
  }

  const score =
    30 * correct +
    15 * wrong +
    30 * (Number(depart) + Number(metroOK) + Number(home)) +
    50 -
    10 * resets;
  const pass = score === 380 && resets === 0 && elapsed <= 150 ? 1 : 0;

  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO test_runs (id, user_id, team_label, case_id, correct, wrong, resets, elapsed, depart, metro_ok, home, score, pass, notes, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    user.id,
    teamLabel,
    caseId,
    correct,
    wrong,
    resets,
    Number(elapsed.toFixed(1)),
    depart ? 1 : 0,
    metroOK ? 1 : 0,
    home ? 1 : 0,
    score,
    pass,
    notes,
    now,
  );

  db.prepare('UPDATE users SET last_active_at = ? WHERE id = ?').run(now, user.id);

  const created = db.prepare('SELECT * FROM test_runs WHERE id = ?').get(id) as RunRow;
  res.status(201).json({ run: serializeRun(created) });
});

app.delete('/api/runs/:id', requireAuth, (req: AuthedRequest, res) => {
  const runId = req.params.id;
  const user = req.authUser!;
  const existing = db.prepare('SELECT id, user_id FROM test_runs WHERE id = ?').get(runId) as
    | { id: string; user_id: string }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Không tìm thấy lượt test.' });
    return;
  }
  if (existing.user_id !== user.id && user.role !== 'admin') {
    res.status(403).json({ error: 'Bạn không có quyền xóa lượt test này.' });
    return;
  }
  db.prepare('DELETE FROM test_runs WHERE id = ?').run(runId);
  res.json({ deleted: true });
});

app.delete('/api/runs', requireAuth, (req: AuthedRequest, res) => {
  db.prepare('DELETE FROM test_runs WHERE user_id = ?').run(req.authUser!.id);
  res.json({ cleared: true });
});

app.get('/api/admin/overview', requireAdmin, (_req, res) => {
  const teamRows = db
    .prepare("SELECT * FROM users WHERE role = 'team' ORDER BY last_active_at DESC")
    .all() as UserRow[];

  const allRuns = db
    .prepare(
      `SELECT r.*, u.username AS account_username, u.team_name AS account_team_name, u.organization AS account_organization
       FROM test_runs r
       JOIN users u ON u.id = r.user_id
       ORDER BY r.created_at DESC
       LIMIT 1000`,
    )
    .all() as Array<
    RunRow & {
      account_username: string;
      account_team_name: string;
      account_organization: string;
    }
  >;

  const runsByUser = new Map<string, typeof allRuns>();
  const runsByCase = new Map<number, typeof allRuns>();

  for (const run of allRuns) {
    const userList = runsByUser.get(run.user_id) || [];
    userList.push(run);
    runsByUser.set(run.user_id, userList);

    const caseList = runsByCase.get(run.case_id) || [];
    caseList.push(run);
    runsByCase.set(run.case_id, caseList);
  }

  const teams = teamRows.map((u) => {
    const uRuns = runsByUser.get(u.id) || [];
    const passedCases = new Set(uRuns.filter((r) => r.pass === 1).map((r) => r.case_id));
    const passRuns = uRuns.filter((r) => r.pass === 1);
    const bestScore = uRuns.length > 0 ? Math.max(...uRuns.map((r) => r.score)) : null;
    const fastestPass =
      passRuns.length > 0 ? Math.min(...passRuns.map((r) => r.elapsed)) : null;
    const drawnCases = parseDrawnCases(u.drawn_cases);

    return {
      id: u.id,
      username: u.username,
      teamName: u.team_name,
      organization: u.organization,
      currentCase: u.current_case,
      drawnCount: drawnCases.length,
      runCount: uRuns.length,
      passRunCount: passRuns.length,
      passedCasesCount: passedCases.size,
      bestScore,
      fastestPass,
      lastRunAt: uRuns[0]?.created_at || null,
      lastActiveAt: u.last_active_at,
      createdAt: u.created_at,
    };
  });

  const caseStats = Array.from({ length: 36 }, (_, idx) => {
    const caseId = idx + 1;
    const cRuns = runsByCase.get(caseId) || [];
    const passRuns = cRuns.filter((r) => r.pass === 1);
    const teamsPassed = new Set(passRuns.map((r) => r.user_id)).size;
    const avgScore =
      cRuns.length > 0
        ? Math.round(cRuns.reduce((sum, r) => sum + r.score, 0) / cRuns.length)
        : null;
    const bestScore = cRuns.length > 0 ? Math.max(...cRuns.map((r) => r.score)) : null;

    return {
      caseId,
      attempts: cRuns.length,
      passes: passRuns.length,
      teamsPassed,
      avgScore,
      bestScore,
    };
  });

  const runs = allRuns.map((r) => ({
    ...serializeRun(r),
    accountUsername: r.account_username,
    accountTeamName: r.account_team_name,
    accountOrganization: r.account_organization,
  }));

  res.json({ teams, runs, caseStats });
});

app.get('/api/admin/teams/:teamId', requireAdmin, (req, res) => {
  const team = db
    .prepare("SELECT * FROM users WHERE id = ? AND role = 'team'")
    .get(req.params.teamId) as UserRow | undefined;
  if (!team) {
    res.status(404).json({ error: 'Không tìm thấy đội thi.' });
    return;
  }
  const runs = db
    .prepare('SELECT * FROM test_runs WHERE user_id = ? ORDER BY created_at DESC LIMIT 500')
    .all(team.id) as RunRow[];

  res.json({
    team: serializeUser(team),
    runs: runs.map(serializeRun),
  });
});

app.delete('/api/admin/teams/:teamId', requireAdmin, (req, res) => {
  const existing = db
    .prepare("SELECT id FROM users WHERE id = ? AND role = 'team'")
    .get(req.params.teamId) as { id: string } | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Không tìm thấy tài khoản đội thi.' });
    return;
  }
  db.prepare('DELETE FROM users WHERE id = ?').run(existing.id);
  res.json({ deleted: true });
});

app.delete('/api/admin/runs/:id', requireAdmin, (req, res) => {
  const info = db.prepare('DELETE FROM test_runs WHERE id = ?').run(req.params.id);
  if (info.changes === 0) {
    res.status(404).json({ error: 'Không tìm thấy lượt test.' });
    return;
  }
  res.json({ deleted: true });
});

async function startServer() {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`R2 Test Lab server running on http://0.0.0.0:${PORT} (${IS_PROD ? 'production' : 'development'})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

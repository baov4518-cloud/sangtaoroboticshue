import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';
const SESSION_SECRET = process.env.SESSION_SECRET?.trim() || crypto.randomBytes(32).toString('hex');
const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const DATA_DIR = path.resolve(process.cwd(), process.env.DATA_DIR?.trim() || 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const DB_PATH = path.join(DATA_DIR, 'r2_lab.json');

interface UserRecord {
  id: string;
  username: string;
  teamName: string;
  organization: string;
  role: 'team' | 'admin';
  passwordHash: string;
  currentCase: number;
  drawnCases: number[];
  createdAt: string;
  lastActiveAt: string;
}

interface RunRecord {
  id: string;
  userId: string;
  teamLabel: string;
  caseId: number;
  correct: number;
  wrong: number;
  resets: number;
  elapsed: number;
  depart: boolean;
  metroOK: boolean;
  home: boolean;
  score: number;
  pass: boolean;
  notes: string;
  createdAt: string;
}

interface StoreData {
  users: UserRecord[];
  runs: RunRecord[];
  adminPasswordHash: string | null;
}

function loadStore(): StoreData {
  try {
    if (!fs.existsSync(DB_PATH)) {
      return { users: [], runs: [], adminPasswordHash: null };
    }
    const raw = fs.readFileSync(DB_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      users: Array.isArray(parsed?.users) ? parsed.users : [],
      runs: Array.isArray(parsed?.runs) ? parsed.runs : [],
      adminPasswordHash: typeof parsed?.adminPasswordHash === 'string' ? parsed.adminPasswordHash : null,
    };
  } catch (err) {
    console.error('Failed to load data store, initializing empty store:', err);
    return { users: [], runs: [], adminPasswordHash: null };
  }
}

const store: StoreData = loadStore();

function saveStore() {
  const tmpPath = `${DB_PATH}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmpPath, DB_PATH);
}

interface AuthedRequest extends Request {
  authUser?: UserRecord;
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

function signToken(user: UserRecord): string {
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

function sanitizeDrawnCases(input: unknown): number[] {
  if (!Array.isArray(input)) return [];
  const unique = new Set<number>();
  for (const item of input) {
    if (Number.isInteger(item) && item >= 1 && item <= 36) {
      unique.add(item);
    }
  }
  return Array.from(unique).slice(0, 36);
}

function serializeUser(user: UserRecord) {
  return {
    id: user.id,
    username: user.username,
    teamName: user.teamName,
    organization: user.organization,
    role: user.role,
    currentCase: user.currentCase,
    drawnCases: sanitizeDrawnCases(user.drawnCases),
    createdAt: user.createdAt,
    lastActiveAt: user.lastActiveAt,
  };
}

function serializeRun(run: RunRecord) {
  return {
    id: run.id,
    userId: run.userId,
    team: run.teamLabel,
    caseId: run.caseId,
    correct: run.correct,
    wrong: run.wrong,
    resets: run.resets,
    elapsed: run.elapsed,
    depart: run.depart,
    metroOK: run.metroOK,
    home: run.home,
    score: run.score,
    pass: run.pass,
    notes: run.notes,
    at: run.createdAt,
  };
}

function getEnvAdminPasscode(): string {
  return process.env.ADMIN_PASSCODE?.trim() || '';
}

function isAdminConfigured(): boolean {
  return getEnvAdminPasscode().length > 0 || Boolean(store.adminPasswordHash);
}

function ensureAdminUserRecord(): UserRecord {
  const existing = store.users.find((u) => u.role === 'admin');
  if (existing) return existing;

  const now = new Date().toISOString();
  const adminUser: UserRecord = {
    id: crypto.randomUUID(),
    username: 'admin',
    teamName: 'Ban Tổ Chức · Robotics Huế 2026',
    organization: 'BTC R2 Huế 2026',
    role: 'admin',
    passwordHash: 'env-or-settings-managed',
    currentCase: 1,
    drawnCases: [],
    createdAt: now,
    lastActiveAt: now,
  };
  store.users.push(adminUser);
  saveStore();
  return adminUser;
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
  const user = store.users.find((u) => u.id === claims.sub);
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

    if (store.users.some((u) => u.username === rawUsername)) {
      res.status(409).json({ error: 'Tên đăng nhập này đã được sử dụng.' });
      return;
    }

    const passwordHash = await hashPassword(password);
    const now = new Date().toISOString();
    const created: UserRecord = {
      id: crypto.randomUUID(),
      username: rawUsername,
      teamName,
      organization,
      role: 'team',
      passwordHash,
      currentCase: 1,
      drawnCases: [],
      createdAt: now,
      lastActiveAt: now,
    };

    store.users.push(created);
    saveStore();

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

    const user = store.users.find((u) => u.username === rawUsername && u.role === 'team');
    if (!user) {
      res.status(401).json({ error: 'Sai tên đăng nhập hoặc mật khẩu.' });
      return;
    }

    const valid = await verifyPassword(password, user.passwordHash);
    if (!valid) {
      res.status(401).json({ error: 'Sai tên đăng nhập hoặc mật khẩu.' });
      return;
    }

    user.lastActiveAt = new Date().toISOString();
    saveStore();

    const token = signToken(user);
    res.json({ token, user: serializeUser(user) });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Không thể đăng nhập lúc này.' });
  }
});

app.post('/api/auth/admin/setup', async (req, res) => {
  try {
    if (getEnvAdminPasscode().length > 0 || store.adminPasswordHash) {
      res.status(409).json({ error: 'Mật khẩu quản trị đã được thiết lập trước đó.' });
      return;
    }

    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (password.length < 6 || password.length > 128) {
      res.status(400).json({ error: 'Mật khẩu quản trị phải từ 6 đến 128 ký tự.' });
      return;
    }

    const passwordHash = await hashPassword(password);
    if (getEnvAdminPasscode().length > 0 || store.adminPasswordHash) {
      res.status(409).json({ error: 'Mật khẩu quản trị đã được thiết lập trước đó.' });
      return;
    }

    store.adminPasswordHash = passwordHash;
    const adminUser = ensureAdminUserRecord();
    adminUser.lastActiveAt = new Date().toISOString();
    saveStore();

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
    } else if (store.adminPasswordHash) {
      valid = await verifyPassword(password, store.adminPasswordHash);
    } else {
      res.status(400).json({ error: 'Chưa thiết lập mật khẩu quản trị. Hãy thiết lập lần đầu.' });
      return;
    }

    if (!valid) {
      res.status(401).json({ error: 'Mật khẩu quản trị không chính xác.' });
      return;
    }

    const adminUser = ensureAdminUserRecord();
    adminUser.lastActiveAt = new Date().toISOString();
    saveStore();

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
  if (Number.isInteger(req.body?.currentCase)) {
    user.currentCase = Math.min(36, Math.max(1, req.body.currentCase));
  }
  if (Array.isArray(req.body?.drawnCases)) {
    user.drawnCases = sanitizeDrawnCases(req.body.drawnCases);
  }
  if (typeof req.body?.teamName === 'string') {
    const trimmed = req.body.teamName.trim();
    if (trimmed.length >= 2 && trimmed.length <= 80) {
      user.teamName = trimmed;
    }
  }
  if (typeof req.body?.organization === 'string') {
    const trimmed = req.body.organization.trim();
    if (trimmed.length <= 100) {
      user.organization = trimmed;
    }
  }
  user.lastActiveAt = new Date().toISOString();
  saveStore();
  res.json({ user: serializeUser(user) });
});

app.get('/api/runs', requireAuth, (req: AuthedRequest, res) => {
  const runs = store.runs
    .filter((r) => r.userId === req.authUser!.id)
    .sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1))
    .slice(0, 500)
    .map(serializeRun);
  res.json({ runs });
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
  const teamLabel = (rawTeamLabel || user.teamName).slice(0, 80);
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
  const pass = score === 380 && resets === 0 && elapsed <= 150;

  const now = new Date().toISOString();
  const created: RunRecord = {
    id: crypto.randomUUID(),
    userId: user.id,
    teamLabel,
    caseId,
    correct,
    wrong,
    resets,
    elapsed: Number(elapsed.toFixed(1)),
    depart,
    metroOK,
    home,
    score,
    pass,
    notes,
    createdAt: now,
  };

  store.runs.push(created);
  user.lastActiveAt = now;
  saveStore();

  res.status(201).json({ run: serializeRun(created) });
});

app.delete('/api/runs/:id', requireAuth, (req: AuthedRequest, res) => {
  const runId = req.params.id;
  const user = req.authUser!;
  const idx = store.runs.findIndex((r) => r.id === runId);
  if (idx === -1) {
    res.status(404).json({ error: 'Không tìm thấy lượt test.' });
    return;
  }
  if (store.runs[idx].userId !== user.id && user.role !== 'admin') {
    res.status(403).json({ error: 'Bạn không có quyền xóa lượt test này.' });
    return;
  }
  store.runs.splice(idx, 1);
  saveStore();
  res.json({ deleted: true });
});

app.delete('/api/runs', requireAuth, (req: AuthedRequest, res) => {
  store.runs = store.runs.filter((r) => r.userId !== req.authUser!.id);
  saveStore();
  res.json({ cleared: true });
});

app.get('/api/admin/overview', requireAdmin, (_req, res) => {
  const teamUsers = store.users
    .filter((u) => u.role === 'team')
    .sort((a, b) => (b.lastActiveAt > a.lastActiveAt ? 1 : -1));

  const userMap = new Map(store.users.map((u) => [u.id, u]));
  const sortedRuns = [...store.runs]
    .sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1))
    .slice(0, 1000);

  const runsByUser = new Map<string, RunRecord[]>();
  const runsByCase = new Map<number, RunRecord[]>();

  for (const run of sortedRuns) {
    const uList = runsByUser.get(run.userId) || [];
    uList.push(run);
    runsByUser.set(run.userId, uList);

    const cList = runsByCase.get(run.caseId) || [];
    cList.push(run);
    runsByCase.set(run.caseId, cList);
  }

  const teams = teamUsers.map((u) => {
    const uRuns = runsByUser.get(u.id) || [];
    const passRuns = uRuns.filter((r) => r.pass);
    const passedCases = new Set(passRuns.map((r) => r.caseId));
    const bestScore = uRuns.length > 0 ? Math.max(...uRuns.map((r) => r.score)) : null;
    const fastestPass = passRuns.length > 0 ? Math.min(...passRuns.map((r) => r.elapsed)) : null;

    return {
      id: u.id,
      username: u.username,
      teamName: u.teamName,
      organization: u.organization,
      currentCase: u.currentCase,
      drawnCount: sanitizeDrawnCases(u.drawnCases).length,
      runCount: uRuns.length,
      passRunCount: passRuns.length,
      passedCasesCount: passedCases.size,
      bestScore,
      fastestPass,
      lastRunAt: uRuns[0]?.createdAt || null,
      lastActiveAt: u.lastActiveAt,
      createdAt: u.createdAt,
    };
  });

  const caseStats = Array.from({ length: 36 }, (_, idx) => {
    const caseId = idx + 1;
    const cRuns = runsByCase.get(caseId) || [];
    const passRuns = cRuns.filter((r) => r.pass);
    const teamsPassed = new Set(passRuns.map((r) => r.userId)).size;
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

  const runs = sortedRuns.map((r) => {
    const owner = userMap.get(r.userId);
    return {
      ...serializeRun(r),
      accountUsername: owner?.username || '—',
      accountTeamName: owner?.teamName || r.teamLabel,
      accountOrganization: owner?.organization || '',
    };
  });

  res.json({ teams, runs, caseStats });
});

app.get('/api/admin/teams/:teamId', requireAdmin, (req, res) => {
  const team = store.users.find((u) => u.id === req.params.teamId && u.role === 'team');
  if (!team) {
    res.status(404).json({ error: 'Không tìm thấy đội thi.' });
    return;
  }
  const runs = store.runs
    .filter((r) => r.userId === team.id)
    .sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1))
    .slice(0, 500)
    .map(serializeRun);

  res.json({
    team: serializeUser(team),
    runs,
  });
});

app.delete('/api/admin/teams/:teamId', requireAdmin, (req, res) => {
  const idx = store.users.findIndex((u) => u.id === req.params.teamId && u.role === 'team');
  if (idx === -1) {
    res.status(404).json({ error: 'Không tìm thấy tài khoản đội thi.' });
    return;
  }
  const [removed] = store.users.splice(idx, 1);
  store.runs = store.runs.filter((r) => r.userId !== removed.id);
  saveStore();
  res.json({ deleted: true });
});

app.delete('/api/admin/runs/:id', requireAdmin, (req, res) => {
  const idx = store.runs.findIndex((r) => r.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Không tìm thấy lượt test.' });
    return;
  }
  store.runs.splice(idx, 1);
  saveStore();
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

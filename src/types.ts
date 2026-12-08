export interface UserProfile {
  id: string;
  username: string;
  teamName: string;
  organization: string;
  role: 'team' | 'admin';
  currentCase: number;
  drawnCases: number[];
  createdAt: string;
  lastActiveAt: string;
}

export interface TestRun {
  id: string;
  userId: string;
  team: string;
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
  at: string;
}

export interface AdminTeamSummary {
  id: string;
  username: string;
  teamName: string;
  organization: string;
  currentCase: number;
  drawnCount: number;
  runCount: number;
  passRunCount: number;
  passedCasesCount: number;
  bestScore: number | null;
  fastestPass: number | null;
  lastRunAt: string | null;
  lastActiveAt: string;
  createdAt: string;
}

export interface AdminRunItem extends TestRun {
  accountUsername: string;
  accountTeamName: string;
  accountOrganization: string;
}

export interface AdminCaseStat {
  caseId: number;
  attempts: number;
  passes: number;
  teamsPassed: number;
  avgScore: number | null;
  bestScore: number | null;
}

export interface AuthStatus {
  adminConfigured: boolean;
  hasEnvAdminPasscode: boolean;
}

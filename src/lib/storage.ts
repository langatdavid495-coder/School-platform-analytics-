import {
  NavSection,
  Role,
  SchoolData,
  SessionIdentity,
  StudentRecord,
} from '../types/kirwa';

const SCHOOLS_KEY = 'kirwa_analytics_v4_schools';
const LEGACY_KEY = 'kirwa_analytics_v3_schools';
const SESSION_KEY = 'kirwa_analytics_v4_session';

let memorySchools: Record<string, SchoolData> | null = null;

function uid(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export { uid };

export function normalizeSchool(raw: Partial<SchoolData>, codeHint?: string): SchoolData {
  const code = String(raw.code || codeHint || '').trim().toUpperCase();
  const name = raw.profile?.name || raw.name || code;
  const normalized: SchoolData = {
    code,
    name,
    county: raw.county || raw.profile?.county || '',
    profile: {
      name,
      motto: raw.profile?.motto || '',
      email: raw.profile?.email || raw.hoe?.email || '',
      phone: raw.profile?.phone || '',
      county: raw.profile?.county || raw.county || '',
      term: raw.profile?.term || 'Term 1',
      logo: raw.profile?.logo || '',
    },
    hoe: {
      name: raw.hoe?.name || 'Head of Examination',
      email: String(raw.hoe?.email || '').toLowerCase(),
      phone: raw.hoe?.phone || '',
      passwordHash: raw.hoe?.passwordHash,
    },
    staff: Array.isArray(raw.staff)
      ? raw.staff.map((st) => ({
          id: st.id || uid('stf'),
          userId: st.userId || '',
          name: st.name || st.email,
          email: String(st.email || '').toLowerCase(),
          phone: st.phone || '',
          role: st.role || 'TR',
          className: st.className || '',
          subject: st.subject || '',
          status: st.status || 'APPROVED',
          passwordHash: st.passwordHash,
          createdAt: st.createdAt || new Date().toISOString(),
        }))
      : [],
    parents: Array.isArray(raw.parents) ? raw.parents : [],
    classes: raw.classes && typeof raw.classes === 'object' ? raw.classes : {},
    exams: Array.isArray(raw.exams)
      ? raw.exams.map((e) => ({
          id: e.id || uid('ex'),
          name: e.name,
          term: e.term || 'Term 1',
          type: e.type || 'Regular',
          date: e.date || new Date().toLocaleDateString(),
          released: Boolean(e.released),
          releaseDate: e.releaseDate,
          releasedClasses: e.releasedClasses || [],
        }))
      : [],
    locked: Boolean(raw.locked),
    subscription: (() => {
      const createdAt = raw.createdAt || new Date().toISOString();
      const defaultTrialEndsAt = new Date(
        new Date(createdAt).getTime() + 30 * 24 * 60 * 60 * 1000,
      ).toISOString();
      const sub = raw.subscription;
      const trialEndsAt = sub?.trialEndsAt || defaultTrialEndsAt;
      const subscriptionEndsAt = sub?.subscriptionEndsAt;
      const now = Date.now();
      let status: 'trial' | 'active' | 'expired' = 'trial';
      if (subscriptionEndsAt && new Date(subscriptionEndsAt).getTime() > now) {
        status = 'active';
      } else if (new Date(trialEndsAt).getTime() > now) {
        status = 'trial';
      } else {
        status = 'expired';
      }
      return {
        status,
        trialEndsAt,
        subscriptionEndsAt,
        lastPayment: sub?.lastPayment,
        history: Array.isArray(sub?.history) ? sub.history : [],
      };
    })(),
    fees: {
      structures: Array.isArray(raw.fees?.structures) ? raw.fees.structures : [],
      payments: Array.isArray(raw.fees?.payments) ? raw.fees.payments : [],
      mpesaEndpoint: raw.fees?.mpesaEndpoint || '',
    },
    attendance: Array.isArray(raw.attendance) ? raw.attendance : [],
    payroll: Array.isArray(raw.payroll) ? raw.payroll : [],
    discipline: Array.isArray(raw.discipline) ? raw.discipline : [],
    books: Array.isArray(raw.books) ? raw.books : [],
    onlineExams: Array.isArray(raw.onlineExams) ? raw.onlineExams : [],
    homework: Array.isArray(raw.homework) ? raw.homework : [],
    schemesOfWork: Array.isArray(raw.schemesOfWork) ? raw.schemesOfWork : [],
    timetable: Array.isArray(raw.timetable) ? raw.timetable : [],
    inventory: Array.isArray(raw.inventory) ? raw.inventory : [],
    announcements: Array.isArray(raw.announcements) ? raw.announcements : [],
    competencies: Array.isArray(raw.competencies) ? raw.competencies : [],
    calendar: Array.isArray(raw.calendar) ? raw.calendar : [],
    promotions: Array.isArray(raw.promotions) ? raw.promotions : [],
    transfers: Array.isArray(raw.transfers) ? raw.transfers : [],
    gradeReleases: Array.isArray(raw.gradeReleases) ? raw.gradeReleases : [],
    gradingScale: raw.gradingScale || null,
    auditLogs: Array.isArray(raw.auditLogs) ? raw.auditLogs : [],
    createdAt: raw.createdAt || new Date().toISOString(),
  };

  return normalized;
}

export function getSchoolLearnerBreakdown(school: SchoolData): {
  total: number;
  classes: Array<{ name: string; count: number }>;
} {
  if (!school.classes) return { total: 0, classes: [] };
  const seenIds = new Set<string>();
  const classes: Array<{ name: string; count: number }> = [];

  for (const [className, stream] of Object.entries(school.classes).sort(([a], [b]) =>
    a.localeCompare(b, undefined, { numeric: true }),
  )) {
    const entries = Object.entries(stream?.students || {});
    let classCount = 0;
    for (const [key, student] of entries) {
      if (!student) continue;
      const normalizedId = String(student.adm || key || '').trim().toUpperCase();
      if (!normalizedId) continue;
      if (!seenIds.has(normalizedId)) {
        seenIds.add(normalizedId);
        classCount += 1;
      }
    }
    if (classCount > 0) {
      classes.push({ name: className, count: classCount });
    }
  }

  return { total: seenIds.size, classes };
}

export function countSchoolLearners(school: SchoolData): number {
  return getSchoolLearnerBreakdown(school).total;
}

export function calculateSubscriptionBreakdown(learnerCount: number, days: number): {
  learners: number;
  days: number;
  ratePer30Days: number;
  dailyRatePerLearner: number;
  perLearnerForPeriod: number;
  rawTotal: number;
  roundedTotal: number;
  capped: boolean;
  payableKes: number;
} {
  const learners = Math.max(0, Math.round(Number(learnerCount) || 0));
  const validDays = Math.min(730, Math.max(1, Math.round(Number(days) || 1)));
  const ratePer30Days = 25;
  const dailyRatePerLearner = ratePer30Days / 30;
  const perLearnerForPeriod = (validDays / 30) * ratePer30Days;
  const rawTotal = learners * perLearnerForPeriod;
  const roundedTotal = Math.round(rawTotal);
  const capped = roundedTotal > 100000;
  const payableKes = learners <= 0 ? 0 : Math.min(100000, Math.max(1, roundedTotal));

  return {
    learners,
    days: validDays,
    ratePer30Days,
    dailyRatePerLearner,
    perLearnerForPeriod,
    rawTotal,
    roundedTotal,
    capped,
    payableKes,
  };
}

export function calculateSubscriptionFee(learnerCount: number, days: number): number {
  return calculateSubscriptionBreakdown(learnerCount, days).payableKes;
}

export function getSchoolSubscriptionStatus(school: SchoolData): {
  status: 'trial' | 'active' | 'expired';
  isUnlocked: boolean;
  daysRemaining: number;
  trialEndsAt: string;
  expiresAt: string;
  isTrial: boolean;
} {
  const createdAt = school.createdAt || new Date().toISOString();
  const trialEndsAt =
    school.subscription?.trialEndsAt ||
    new Date(new Date(createdAt).getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();
  const subscriptionEndsAt = school.subscription?.subscriptionEndsAt;
  const now = Date.now();

  if (subscriptionEndsAt && new Date(subscriptionEndsAt).getTime() > now) {
    const diffMs = new Date(subscriptionEndsAt).getTime() - now;
    const daysRemaining = Math.max(0, Math.ceil(diffMs / (24 * 60 * 60 * 1000)));
    return {
      status: 'active',
      isUnlocked: true,
      daysRemaining,
      trialEndsAt,
      expiresAt: subscriptionEndsAt,
      isTrial: false,
    };
  }

  if (new Date(trialEndsAt).getTime() > now) {
    const diffMs = new Date(trialEndsAt).getTime() - now;
    const daysRemaining = Math.max(0, Math.ceil(diffMs / (24 * 60 * 60 * 1000)));
    return {
      status: 'trial',
      isUnlocked: true,
      daysRemaining,
      trialEndsAt,
      expiresAt: trialEndsAt,
      isTrial: true,
    };
  }

  return {
    status: 'expired',
    isUnlocked: false,
    daysRemaining: 0,
    trialEndsAt,
    expiresAt: subscriptionEndsAt || trialEndsAt,
    isTrial: false,
  };
}

export function loadSchools(): Record<string, SchoolData> {
  if (memorySchools) return memorySchools;
  try {
    const raw = localStorage.getItem(SCHOOLS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, Partial<SchoolData>>;
      const map: Record<string, SchoolData> = {};
      Object.entries(parsed).forEach(([k, v]) => {
        map[k.toUpperCase()] = normalizeSchool(v, k);
      });
      memorySchools = map;
      return map;
    }

    // One-time non-destructive migration of non-secret school structure from legacy HTML key.
    const legacy = localStorage.getItem(LEGACY_KEY);
    if (legacy) {
      const parsed = JSON.parse(legacy) as Record<string, Record<string, unknown>>;
      const map: Record<string, SchoolData> = {};
      Object.entries(parsed).forEach(([k, v]) => {
        map[k.toUpperCase()] = normalizeSchool(v as Partial<SchoolData>, k);
      });
      memorySchools = map;
      saveSchools(map);
      return map;
    }
  } catch {
    // Ignore storage read errors
  }
  memorySchools = {};
  return memorySchools;
}

export function saveSchools(schools: Record<string, SchoolData>): { ok: boolean; error?: string } {
  memorySchools = schools;
  try {
    localStorage.setItem(SCHOOLS_KEY, JSON.stringify(schools));
    return { ok: true };
  } catch {
    return {
      ok: false,
      error: 'Browser storage is full. Download a backup and remove large uploaded files.',
    };
  }
}

export function saveSchool(school: SchoolData): { ok: boolean; error?: string } {
  const all = { ...loadSchools(), [school.code.toUpperCase()]: school };
  return saveSchools(all);
}

export function loadSession(): SessionIdentity | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const sess = JSON.parse(raw) as SessionIdentity;
    if (!sess?.code || !sess?.role || !sess?.email) return null;
    const s = loadSchools()[sess.code.toUpperCase()];
    if (!s) return null;
    if (sess.role === 'HOE') {
      if (s.hoe.email.toLowerCase() !== sess.email.toLowerCase()) return null;
      return sess;
    }
    if (sess.role === 'LEARNER') {
      const found = Object.values(s.classes).some((c) => Boolean(c.students[sess.learnerAdm || '']));
      return found ? sess : null;
    }
    if (sess.role === 'PARENT') {
      const found = s.parents.some((p) => p.phone === sess.email && p.adm === sess.childAdm);
      return found ? sess : null;
    }
    const staff = s.staff.find(
      (x) =>
        x.email.toLowerCase() === sess.email.toLowerCase() &&
        x.role === sess.role &&
        x.status === 'APPROVED',
    );
    return staff ? sess : null;
  } catch {
    return null;
  }
}

export function saveSession(session: SessionIdentity): void {
  try {
    // Only non-secret identity fields are persisted for instant reload.
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage write errors
  }
}

export function clearSession(): void {
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch {
    // Ignore
  }
}

export function appendAudit(
  school: SchoolData,
  session: SessionIdentity | null,
  action: string,
  detail = '',
): SchoolData {
  const entry = {
    id: uid('aud'),
    at: new Date().toISOString(),
    user: session?.email || 'system',
    role: session?.role || 'SYSTEM',
    action,
    detail: detail.slice(0, 180),
  };
  const auditLogs = [...school.auditLogs, entry].slice(-1000);
  return { ...school, auditLogs };
}

export function getAccessibleStudents(
  school: SchoolData,
  session: SessionIdentity,
): StudentRecord[] {
  let list: StudentRecord[] = [];
  Object.entries(school.classes).forEach(([cn, cls]) => {
    Object.values(cls.students).forEach((st) => {
      list.push({ ...st, className: cn });
    });
  });

  if (session.role === 'LEARNER') {
    return list.filter((s) => s.adm === session.learnerAdm);
  }
  if (session.role === 'PARENT') {
    return list.filter((s) => s.adm === session.childAdm);
  }
  if (['CT', 'TR'].includes(session.role) && session.staffClass) {
    return list.filter((s) => s.className === session.staffClass);
  }
  return list;
}

export function getAccessibleClasses(school: SchoolData, session: SessionIdentity): string[] {
  const all = Object.keys(school.classes);
  if (['CT', 'TR'].includes(session.role) && session.staffClass) {
    return all.filter((c) => c === session.staffClass);
  }
  return all;
}

const ROLE_ACCESS: Record<Role, NavSection[]> = {
  HOE: [
    'dashboard', 'intelligence', 'meet', 'setup', 'students', 'staff', 'exams', 'examSetter', 'results',
    'reports', 'progressTrends', 'fees', 'attendance', 'payroll', 'discipline', 'library', 'onlineExams',
    'homework', 'competencies', 'timetable', 'inventory', 'communication', 'calendar', 'promotion',
    'transfers', 'certificates', 'cards', 'grading', 'teacherAnalytics', 'audit', 'assistant',
    'network', 'backup',
  ],
  HOS: [
    'dashboard', 'intelligence', 'meet', 'setup', 'students', 'staff', 'exams', 'examSetter', 'results',
    'reports', 'progressTrends', 'fees', 'attendance', 'payroll', 'discipline', 'library', 'onlineExams',
    'homework', 'competencies', 'timetable', 'inventory', 'communication', 'calendar', 'promotion',
    'transfers', 'certificates', 'cards', 'grading', 'teacherAnalytics', 'audit', 'assistant',
    'network', 'backup',
  ],
  PRINCIPAL: [
    'dashboard', 'intelligence', 'meet', 'setup', 'students', 'staff', 'exams', 'examSetter', 'results',
    'reports', 'progressTrends', 'fees', 'attendance', 'payroll', 'discipline', 'library', 'onlineExams',
    'homework', 'competencies', 'timetable', 'inventory', 'communication', 'calendar', 'promotion',
    'transfers', 'certificates', 'cards', 'grading', 'teacherAnalytics', 'audit', 'assistant',
    'network', 'backup',
  ],
  DEPUTY: [
    'dashboard', 'intelligence', 'meet', 'setup', 'students', 'staff', 'exams', 'examSetter', 'results',
    'reports', 'progressTrends', 'fees', 'attendance', 'discipline', 'library', 'onlineExams', 'homework',
    'competencies', 'timetable', 'inventory', 'communication', 'calendar', 'promotion', 'transfers',
    'certificates', 'cards', 'teacherAnalytics', 'assistant',
  ],
  CT: [
    'dashboard', 'meet', 'students', 'attendance', 'discipline', 'examSetter', 'results', 'reports',
    'progressTrends', 'homework', 'library', 'scheme', 'competencies', 'timetable', 'certificates',
    'cards', 'assistant',
  ],
  TR: [
    'dashboard', 'meet', 'examSetter', 'results', 'progressTrends', 'onlineExams', 'homework', 'scheme',
    'competencies', 'timetable', 'assistant',
  ],
  HOD: [
    'dashboard', 'intelligence', 'meet', 'examSetter', 'results', 'reports', 'progressTrends', 'staff',
    'onlineExams', 'homework', 'scheme', 'competencies', 'cards', 'assistant',
  ],
  BURSAR: ['dashboard', 'meet', 'fees', 'payroll', 'cards', 'assistant'],
  LIBRARIAN: ['dashboard', 'meet', 'library', 'inventory', 'cards', 'assistant'],
  SECRETARY: ['dashboard', 'meet', 'setup', 'students', 'attendance', 'communication', 'calendar', 'transfers', 'cards'],
  LEARNER: ['dashboard', 'meet', 'results', 'progressTrends', 'attendance', 'onlineExams', 'homework', 'library'],
  PARENT: ['dashboard', 'meet', 'results', 'progressTrends', 'fees', 'attendance', 'homework'],
};

export function canAccessSection(role: Role, section: NavSection): boolean {
  return ROLE_ACCESS[role]?.includes(section) ?? section === 'dashboard';
}

export function getDefaultSectionForRole(role: Role): NavSection {
  const map: Record<Role, NavSection> = {
    HOE: 'dashboard',
    HOS: 'dashboard',
    PRINCIPAL: 'dashboard',
    DEPUTY: 'dashboard',
    CT: 'students',
    TR: 'results',
    HOD: 'reports',
    BURSAR: 'fees',
    LIBRARIAN: 'library',
    SECRETARY: 'students',
    LEARNER: 'results',
    PARENT: 'results',
  };
  const target = map[role] || 'dashboard';
  return canAccessSection(role, target) ? target : 'dashboard';
}

export function canManageSchool(role: Role): boolean {
  return ['HOE', 'HOS', 'PRINCIPAL'].includes(role);
}

export function canEditMarks(
  session: SessionIdentity,
  className: string,
  subject: string,
): boolean {
  if (['HOE', 'HOS', 'PRINCIPAL', 'DEPUTY'].includes(session.role)) return true;
  if (session.role === 'CT') return !session.staffClass || session.staffClass === className;
  if (session.role === 'TR') {
    return (
      (!session.staffClass || session.staffClass === className) &&
      (!session.staffSubject || session.staffSubject.toLowerCase() === subject.toLowerCase())
    );
  }
  if (session.role === 'HOD') {
    return !session.staffSubject || session.staffSubject.toLowerCase() === subject.toLowerCase();
  }
  return false;
}

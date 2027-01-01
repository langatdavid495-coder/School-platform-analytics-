export type Role =
  | 'HOE'
  | 'HOS'
  | 'PRINCIPAL'
  | 'DEPUTY'
  | 'CT'
  | 'TR'
  | 'HOD'
  | 'BURSAR'
  | 'LIBRARIAN'
  | 'SECRETARY'
  | 'LEARNER'
  | 'PARENT';

export type CurriculumSystem = 'CBC' | '844';

export type NavSection =
  | 'dashboard'
  | 'intelligence'
  | 'meet'
  | 'setup'
  | 'students'
  | 'staff'
  | 'exams'
  | 'examSetter'
  | 'results'
  | 'reports'
  | 'progressTrends'
  | 'fees'
  | 'attendance'
  | 'payroll'
  | 'discipline'
  | 'library'
  | 'onlineExams'
  | 'homework'
  | 'scheme'
  | 'competencies'
  | 'timetable'
  | 'inventory'
  | 'communication'
  | 'calendar'
  | 'promotion'
  | 'transfers'
  | 'certificates'
  | 'cards'
  | 'grading'
  | 'teacherAnalytics'
  | 'audit'
  | 'assistant'
  | 'network'
  | 'backup';

export interface PasswordHash {
  algo: 'pbkdf2-sha256' | 'sha256-salted';
  salt: string;
  hash: string;
  iterations?: number;
}

export interface MarkEntry {
  raw: number;
  outOf: number;
  pct: number;
  grade: string;
  updatedAt?: string;
}

export interface StudentRecord {
  adm: string;
  name: string;
  className: string;
  parentPhone?: string;
  assessmentNumber?: string;
  pathway?: string;
  stream?: string;
  pinHash?: PasswordHash;
  marks: Record<string, Record<string, MarkEntry>>;
}

export interface ClassStream {
  system: CurriculumSystem;
  pathway?: string;
  subjects: string[];
  students: Record<string, StudentRecord>;
  teacherEmail?: string;
}

export interface StaffAccount {
  id: string;
  userId?: string;
  name: string;
  email: string;
  phone?: string;
  role: Role;
  className?: string;
  subject?: string;
  status: 'APPROVED' | 'PENDING' | 'REJECTED';
  passwordHash?: PasswordHash;
  createdAt: string;
}

export interface ParentLink {
  id: string;
  name: string;
  phone: string;
  adm: string;
  pinHash?: PasswordHash;
  createdAt: string;
}

export interface ExamCycle {
  id: string;
  name: string;
  term: string;
  type: 'Regular' | 'End-Term Combined' | 'Speed Test' | 'SPA';
  date: string;
  released?: boolean;
  releaseDate?: string;
  releasedClasses?: string[];
}

export interface FeeStructure {
  id: string;
  className: string;
  term: string;
  amount: number;
}

export interface FeePayment {
  id: string;
  adm: string;
  name: string;
  className: string;
  amount: number;
  method: 'M-PESA' | 'Cash' | 'Bank';
  ref: string;
  date: string;
}

export interface AttendanceRecord {
  id: string;
  date: string;
  adm: string;
  name: string;
  className: string;
  status: 'Present' | 'Absent' | 'Late';
}

export interface PayrollRecord {
  id: string;
  staffName: string;
  staffEmail: string;
  month: string;
  gross: number;
  deductions: number;
  net: number;
  createdAt: string;
}

export interface DisciplineRecord {
  id: string;
  date: string;
  adm: string;
  name: string;
  className: string;
  offence: string;
  action: string;
}

export interface BookLoan {
  id: string;
  adm: string;
  name: string;
  className: string;
  date: string;
  returned: boolean;
  returnedAt?: string;
}

export interface LibraryBook {
  id: string;
  title: string;
  author: string;
  copies: number;
  available: number;
  loans: BookLoan[];
}

export interface OnlineQuestion {
  q: string;
  opts: [string, string, string, string];
  ans: 'A' | 'B' | 'C' | 'D';
}

export interface OnlineAttempt {
  id: string;
  adm: string;
  name: string;
  score: number;
  originalScore?: number;
  total: number;
  cancelled?: boolean;
  grade?: string;
  answers: Array<{ question: number; picked: string; correct: boolean }>;
  date: string;
}

export interface OnlineExam {
  id: string;
  title: string;
  className: string;
  questions: OnlineQuestion[];
  attempts: OnlineAttempt[];
  date: string;
}

export interface HomeworkSubmission {
  id: string;
  adm: string;
  name: string;
  fileName: string;
  dataUrl: string;
  date: string;
  mark?: string;
  comment?: string;
}

export interface HomeworkItem {
  id: string;
  title: string;
  className: string;
  due: string;
  fileName: string;
  dataUrl: string;
  submissions: HomeworkSubmission[];
  createdAt: string;
}

export interface SchemeEntry {
  id: string;
  teacherEmail: string;
  teacherName: string;
  className: string;
  subject: string;
  term: string;
  year: string;
  week: string;
  lessons: string;
  topic: string;
  subtopic: string;
  outcomes: string;
  activities: string;
  inquiry: string;
  resources: string;
  assessment: string;
  remarks: string;
  updatedAt: string;
}

export interface TimetableEntry {
  id: string;
  day: string;
  period: string;
  className: string;
  subject: string;
  teacher: string;
  room: string;
}

export interface InventoryItem {
  id: string;
  name: string;
  category: string;
  qty: number;
  location: string;
  updatedAt: string;
}

export interface AnnouncementItem {
  id: string;
  message: string;
  audience: 'All school' | 'Parents' | 'Learners' | 'Staff';
  by: string;
  at: string;
}

export interface CompetencyRecord {
  id: string;
  adm: string;
  name: string;
  subject: string;
  strand: string;
  substrand: string;
  outcome: string;
  level: string;
  by: string;
  at: string;
}

export interface CalendarEvent {
  id: string;
  title: string;
  date: string;
  type: 'Term dates' | 'Examination' | 'Holiday' | 'Meeting' | 'Sports' | 'Other';
  details: string;
}

export interface PromotionRecord {
  id: string;
  from: string;
  to: string;
  count: number;
  by: string;
  at: string;
}

export interface TransferRecord {
  id: string;
  adm: string;
  name: string;
  from: string;
  destination: string;
  date: string;
  reason: string;
  status: string;
  at: string;
}

export interface GradeRelease {
  key: string;
  grade: string;
  classNames: string[];
  system: CurriculumSystem;
  mode: 'combined' | 'end';
  term: string;
  exam: string;
  exams: string[];
  learnerCount: number;
  createdAt: string;
  releasedByName?: string;
  releasedByRole?: string;
}

export interface GradingScale {
  EE: number;
  ME: number;
  AE: number;
  BE: number;
}

export interface AuditLog {
  id: string;
  at: string;
  user: string;
  role: Role | string;
  action: string;
  detail: string;
}

export interface SchoolProfile {
  name: string;
  motto: string;
  email: string;
  phone: string;
  county: string;
  term: string;
  logo: string;
}

export interface SchoolSubscriptionPayment {
  reference: string;
  receipt?: string;
  amount: number;
  days: number;
  learnerCount: number;
  paidAt: string;
  payerPhone?: string;
  payerEmail?: string;
  channel?: string;
}

export interface SchoolSubscription {
  status: 'trial' | 'active' | 'expired';
  trialEndsAt: string;
  subscriptionEndsAt?: string;
  lastPayment?: SchoolSubscriptionPayment;
  history?: Array<SchoolSubscriptionPayment & { expiresAt: string }>;
}

export interface SchoolData {
  code: string;
  name: string;
  county: string;
  profile: SchoolProfile;
  hoe: {
    name: string;
    email: string;
    phone?: string;
    passwordHash?: PasswordHash;
  };
  staff: StaffAccount[];
  parents: ParentLink[];
  classes: Record<string, ClassStream>;
  exams: ExamCycle[];
  locked: boolean;
  subscription?: SchoolSubscription;
  fees: {
    structures: FeeStructure[];
    payments: FeePayment[];
    mpesaEndpoint?: string;
  };
  attendance: AttendanceRecord[];
  payroll: PayrollRecord[];
  discipline: DisciplineRecord[];
  books: LibraryBook[];
  onlineExams: OnlineExam[];
  homework: HomeworkItem[];
  schemesOfWork: SchemeEntry[];
  timetable: TimetableEntry[];
  inventory: InventoryItem[];
  announcements: AnnouncementItem[];
  competencies: CompetencyRecord[];
  calendar: CalendarEvent[];
  promotions: PromotionRecord[];
  transfers: TransferRecord[];
  gradeReleases: GradeRelease[];
  gradingScale: GradingScale | null;
  auditLogs: AuditLog[];
  createdAt: string;
}

export interface SessionIdentity {
  code: string;
  role: Role;
  email: string;
  name: string;
  learnerAdm?: string;
  childAdm?: string;
  staffClass?: string;
  staffSubject?: string;
  createdAt: number;
}

export const ROLE_LABELS: Record<Role, string> = {
  HOE: 'Head of Examination',
  HOS: 'Head of School',
  PRINCIPAL: 'Principal',
  DEPUTY: 'Deputy Head',
  CT: 'Class Teacher',
  TR: 'Subject Teacher',
  HOD: 'Head of Department',
  BURSAR: 'Bursar',
  LIBRARIAN: 'Librarian',
  SECRETARY: 'Secretary',
  LEARNER: 'Learner',
  PARENT: 'Parent',
};

export const STAFF_ASSIGNABLE_ROLES: Role[] = [
  'CT',
  'TR',
  'HOD',
  'HOS',
  'PRINCIPAL',
  'DEPUTY',
  'BURSAR',
  'LIBRARIAN',
  'SECRETARY',
];

export const PATHWAYS = ['STEM', 'Social Sciences', 'Arts & Sports Science'] as const;
export const TERMS = ['Term 1', 'Term 2', 'Term 3'] as const;
export const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Activity,
  ArrowLeftRight,
  ArrowUpRight,
  Award,
  BarChart3,
  BookOpen,
  Calendar,
  CheckSquare,
  ClipboardCheck,
  DatabaseBackup,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  Home,
  IdCard,
  LayoutGrid,
  Lock,
  LogOut,
  Menu,
  MessageCircle,
  MessageSquare,
  Package,
  RefreshCw,
  Scale,
  School,
  Search,
  Shield,
  Sparkles,
  TrendingUp,
  Users,
  Video,
  Wallet,
  X,
} from 'lucide-react';
import { AuthView } from './components/AuthView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { KirwaLogo } from './components/KirwaLogo';
import { DashboardModule } from './components/modules/DashboardModule';
import {
  CompetenciesModule,
  HomeworkModule,
  OnlineExamsModule,
  SchemeOfWorkModule,
} from './components/modules/LearningModules';
import { KirwaAIChatModule } from './components/modules/KirwaAIChatModule';
import { KirwaMeetModule } from './components/modules/KirwaMeetModule';
import { ExamSetterModule } from './components/modules/ExamSetterModule';
import { ProgressTrendsModule } from './components/modules/ProgressTrendsModule';
import { CardsPassesModule } from './components/modules/CardsPassesModule';
import { OfflineIndicator, PWAInstallButton } from './components/PWAControls';
import { SchoolSubscriptionModal } from './components/SchoolSubscriptionModal';
import {
  AuditLogModule,
  BackupModule,
  CalendarModule,
  CertificatesModule,
  CommunicationModule,
  GradingSettingsModule,
  IntelligenceModule,
  InventoryModule,
  NetworkModule,
  PromotionModule,
  TeacherAnalyticsModule,
  TimetableModule,
  TransfersModule,
} from './components/modules/ManagementModules';
import {
  AttendanceModule,
  DisciplineModule,
  FeesModule,
  LibraryModule,
  PayrollModule,
} from './components/modules/OperationsModules';
import { ReportsMeritModule } from './components/modules/ReportsMeritModule';
import { ExamsModule, ResultsModule } from './components/modules/ResultsExamsModule';
import { SchoolSetupModule } from './components/modules/SchoolSetupModule';
import { StaffAccountsModule } from './components/modules/StaffAccountsModule';
import { StudentsModule } from './components/modules/StudentsModule';
import { UIProvider, useUI } from './components/UI';
import { auth, signOutFromFirebase } from './lib/firebase';
import {
  CloudMembership,
  ensureUserProfile,
  loadSchoolFromCloud,
  loadUserMemberships,
  setDefaultSchoolId,
  subscribeExams,
  subscribeGradeReleases,
  subscribeSchoolMember,
  subscribeStudents,
  subscribeUserMemberships,
  syncSchoolDiff,
} from './lib/firestoreStore';
import {
  canAccessSection,
  canManageSchool,
  clearSession,
  getDefaultSectionForRole,
  getSchoolSubscriptionStatus,
  saveSchool,
} from './lib/storage';
import { NavSection, ROLE_LABELS, SchoolData, SessionIdentity } from './types/kirwa';

const LAST_SCHOOL_KEY = 'kirwa_last_school_id';

interface NavItem {
  id: NavSection;
  label: string;
  group: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', group: 'Overview', icon: Home },
  { id: 'intelligence', label: 'Intelligence Centre', group: 'Overview', icon: Activity },
  { id: 'assistant', label: 'Kirwa AI', group: 'Overview', icon: MessageCircle },
  { id: 'meet', label: 'Kirwa Meet', group: 'Overview', icon: Video },
  { id: 'setup', label: 'School Setup', group: 'Academics', icon: School },
  { id: 'students', label: 'Students', group: 'Academics', icon: Users },
  { id: 'staff', label: 'Staff & Accounts', group: 'Academics', icon: Shield },
  { id: 'exams', label: 'Assessments', group: 'Academics', icon: ClipboardCheck },
  { id: 'examSetter', label: 'AI Exam Setter', group: 'Academics', icon: Sparkles },
  { id: 'results', label: 'Results & Marks', group: 'Academics', icon: BarChart3 },
  { id: 'reports', label: 'Reports & Merit', group: 'Academics', icon: FileSpreadsheet },
  { id: 'progressTrends', label: 'Progress Trends', group: 'Academics', icon: TrendingUp },
  { id: 'fees', label: 'Fees', group: 'Operations', icon: Wallet },
  { id: 'attendance', label: 'Attendance', group: 'Operations', icon: CheckSquare },
  { id: 'payroll', label: 'Payroll', group: 'Operations', icon: LayoutGrid },
  { id: 'discipline', label: 'Discipline', group: 'Operations', icon: Scale },
  { id: 'library', label: 'Library', group: 'Operations', icon: BookOpen },
  { id: 'onlineExams', label: 'Online Exams', group: 'Learning', icon: FileText },
  { id: 'homework', label: 'PDF Homework', group: 'Learning', icon: FileText },
  { id: 'scheme', label: 'Scheme of Work', group: 'Learning', icon: FileSpreadsheet },
  { id: 'competencies', label: 'Competencies', group: 'Learning', icon: GraduationCap },
  { id: 'timetable', label: 'Timetable', group: 'Administration', icon: Calendar },
  { id: 'inventory', label: 'Inventory', group: 'Administration', icon: Package },
  { id: 'communication', label: 'Announcements', group: 'Administration', icon: MessageSquare },
  { id: 'calendar', label: 'Calendar', group: 'Administration', icon: Calendar },
  { id: 'promotion', label: 'Class Promotion', group: 'Administration', icon: ArrowUpRight },
  { id: 'transfers', label: 'Transfers', group: 'Administration', icon: ArrowLeftRight },
  { id: 'certificates', label: 'Certificates', group: 'Administration', icon: Award },
  { id: 'cards', label: 'ID & Exam Cards', group: 'Administration', icon: IdCard },
  { id: 'grading', label: 'Grading Settings', group: 'System', icon: Scale },
  { id: 'teacherAnalytics', label: 'Teacher Analysis', group: 'System', icon: BarChart3 },
  { id: 'audit', label: 'Audit Log', group: 'System', icon: Shield },
  { id: 'network', label: 'Multi-School', group: 'System', icon: School },
  { id: 'backup', label: 'Backup & Restore', group: 'System', icon: DatabaseBackup },
];

function KirwaApp() {
  const { toast } = useUI();

  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [memberships, setMemberships] = useState<CloudMembership[]>([]);
  const [loadingMemberships, setLoadingMemberships] = useState(false);
  const [loadingSchool, setLoadingSchool] = useState(false);
  const [fatalError, setFatalError] = useState<Error | null>(null);

  const [activeSchoolId, setActiveSchoolId] = useState<string | null>(null);
  const [session, setSession] = useState<SessionIdentity | null>(null);
  const [school, setSchool] = useState<SchoolData | null>(null);
  const [section, setSection] = useState<NavSection>('dashboard');
  const [searchQuery, setSearchQuery] = useState('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [subModalOpen, setSubModalOpen] = useState(false);
  const [initialMeetCode, setInitialMeetCode] = useState<string>(() => {
    try {
      return new URLSearchParams(window.location.search).get('meet') || '';
    } catch {
      return '';
    }
  });

  const schoolRef = useRef<SchoolData | null>(null);
  const initialMeetCodeRef = useRef<string>(initialMeetCode);
  const syncChainRef = useRef<Promise<void>>(Promise.resolve());
  const autoPromptedExpiredRef = useRef<string | null>(null);

  const subscriptionStatus = useMemo(
    () => (school ? getSchoolSubscriptionStatus(school) : null),
    [school],
  );

  useEffect(() => {
    if (
      school &&
      session &&
      subscriptionStatus?.status === 'expired' &&
      canManageSchool(session.role) &&
      autoPromptedExpiredRef.current !== school.code
    ) {
      autoPromptedExpiredRef.current = school.code;
      setSubModalOpen(true);
    }
  }, [school, session, subscriptionStatus]);

  useEffect(() => {
    schoolRef.current = school;
  }, [school]);

  useEffect(() => {
    initialMeetCodeRef.current = initialMeetCode;
  }, [initialMeetCode]);

  const handleConsumeInitialMeetCode = useCallback(() => {
    setInitialMeetCode('');
    initialMeetCodeRef.current = '';
    try {
      if (window.location.search.includes('meet=')) {
        const url = new URL(window.location.href);
        url.searchParams.delete('meet');
        window.history.replaceState({}, '', url.toString());
      }
    } catch {
      // ignore
    }
  }, []);

  // Surface async Firestore permission errors to ErrorBoundary.
  if (fatalError) {
    throw fatalError;
  }

  const openSchoolByMembership = useCallback(
    async (fbUser: User, m: CloudMembership) => {
      setLoadingSchool(true);
      try {
        const loaded = await loadSchoolFromCloud(m.schoolId, m.role);
        const sess: SessionIdentity = {
          code: m.schoolCode || loaded.code,
          role: m.role,
          email: (fbUser.email || '').toLowerCase(),
          name: fbUser.displayName || loaded.hoe.name || fbUser.email || 'User',
          staffClass: m.className || '',
          staffSubject: m.subject || '',
          createdAt: Date.now(),
        };
        try {
          localStorage.setItem(LAST_SCHOOL_KEY, m.schoolId);
        } catch {
          // ignore
        }
        saveSchool(loaded);
        setActiveSchoolId(m.schoolId);
        setSchool(loaded);
        schoolRef.current = loaded;
        setSession(sess);
        setSection(initialMeetCodeRef.current ? 'meet' : getDefaultSectionForRole(m.role));
        void setDefaultSchoolId(fbUser.uid, m.schoolId).catch(() => undefined);
      } catch (err) {
        if (err instanceof Error && err.message.startsWith('{')) {
          setFatalError(err);
        } else {
          toast(err instanceof Error ? err.message : 'Could not load school workspace.', 'error');
        }
      } finally {
        setLoadingSchool(false);
      }
    },
    [toast],
  );

  const refreshMemberships = useCallback(
    async (fbUser: User, autoOpen = false) => {
      setLoadingMemberships(true);
      try {
        const defaultId = await ensureUserProfile(fbUser);
        const list = await loadUserMemberships(fbUser.uid);
        setMemberships(list);
        if (autoOpen) {
          let lastId = '';
          try {
            lastId = localStorage.getItem(LAST_SCHOOL_KEY) || '';
          } catch {
            // ignore
          }
          const approved = list.filter((x) => x.status === 'APPROVED');
          const preferred =
            approved.find((x) => x.schoolId === lastId) ||
            approved.find((x) => x.schoolId === defaultId) ||
            (approved.length === 1 ? approved[0] : undefined);
          if (preferred) {
            await openSchoolByMembership(fbUser, preferred);
          }
        }
      } catch (err) {
        if (err instanceof Error && err.message.startsWith('{')) {
          setFatalError(err);
        } else {
          toast(err instanceof Error ? err.message : 'Could not fetch memberships.', 'error');
        }
      } finally {
        setLoadingMemberships(false);
      }
    },
    [openSchoolByMembership, toast],
  );

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (fbUser) => {
      setUser(fbUser);
      setAuthReady(true);
      if (!fbUser) {
        setMemberships([]);
        setActiveSchoolId(null);
        setSession(null);
        setSchool(null);
        schoolRef.current = null;
        return;
      }
      let hasInviteLink = false;
      try {
        hasInviteLink = Boolean(new URLSearchParams(window.location.search).get('school'));
      } catch {
        // ignore
      }
      void refreshMemberships(fbUser, !hasInviteLink);
    });
    return () => unsub();
  }, [refreshMemberships]);

  // Real-time auto-redirect: only listen while waiting on a PENDING request outside a school
  const pendingIdsRef = useRef<Set<string>>(new Set());
  const pendingItemsRef = useRef<CloudMembership[]>([]);
  const autoRedirectedRef = useRef<Set<string>>(new Set());
  const pendingKey = useMemo(
    () =>
      memberships
        .filter((m) => m.status === 'PENDING')
        .map((m) => m.schoolId)
        .sort()
        .join(','),
    [memberships],
  );

  useEffect(() => {
    const pendingList = memberships.filter((m) => m.status === 'PENDING');
    pendingItemsRef.current = pendingList;
    pendingIdsRef.current = new Set(pendingList.map((m) => m.schoolId));
    if (pendingList.length === 0) {
      autoRedirectedRef.current.clear();
    }
  }, [memberships]);

  useEffect(() => {
    if (!user || school || !pendingKey) return;

    const uid = user.uid;
    const handleApproved = (m: CloudMembership) => {
      if (m.status !== 'APPROVED' || autoRedirectedRef.current.has(m.schoolId)) return;
      autoRedirectedRef.current.add(m.schoolId);
      try {
        if (window.location.search.includes('school=')) {
          const url = new URL(window.location.href);
          url.searchParams.delete('school');
          window.history.replaceState({}, '', url.toString());
        }
      } catch {
        // ignore
      }
      toast(
        `Approved! Opening your ${ROLE_LABELS[m.role]} panel for ${m.schoolName}...`,
        'success',
      );
      void openSchoolByMembership(user, m);
    };

    const unsubList = subscribeUserMemberships(uid, (liveList) => {
      setMemberships((prev) =>
        liveList.map((item) => {
          const existing = prev.find((p) => p.schoolId === item.schoolId);
          if (item.status === 'PENDING' && existing?.status === 'APPROVED') {
            return existing;
          }
          return item;
        }),
      );
      const newlyApproved = liveList.find(
        (m) => m.status === 'APPROVED' && pendingIdsRef.current.has(m.schoolId),
      );
      if (newlyApproved) handleApproved(newlyApproved);
    });

    // Also watch each pending school's authoritative /members/{uid} doc directly
    const unsubMembers = pendingItemsRef.current.map((pendingItem) =>
      subscribeSchoolMember(pendingItem, uid, (updated) => {
        if (updated.status !== 'PENDING') {
          setMemberships((prev) =>
            prev.map((x) => (x.schoolId === updated.schoolId ? updated : x)),
          );
        }
        if (updated.status === 'APPROVED') {
          handleApproved(updated);
        }
      }),
    );

    return () => {
      unsubList();
      unsubMembers.forEach((fn) => fn());
    };
  }, [openSchoolByMembership, pendingKey, school, toast, user]);

  const visibleNav = useMemo(
    () => (session ? NAV_ITEMS.filter((item) => canAccessSection(session.role, item.id)) : []),
    [session],
  );

  useEffect(() => {
    if (session && !canAccessSection(session.role, section)) {
      setSection('dashboard');
    }
  }, [session, section]);

  // Real-time sync for official grade releases and exam release flags across all panels
  const seenReleaseKeysRef = useRef<Set<string>>(new Set());
  const releasesPrimedRef = useRef<boolean>(false);
  const activeRole = session?.role;
  const activeStaffClass = session?.staffClass || '';

  useEffect(() => {
    if (!activeSchoolId || !activeRole) {
      seenReleaseKeysRef.current.clear();
      releasesPrimedRef.current = false;
      return;
    }

    seenReleaseKeysRef.current = new Set(
      (schoolRef.current?.gradeReleases || []).map((r) => `${r.key}|${r.createdAt}`),
    );
    releasesPrimedRef.current = false;

    const unsubReleases = subscribeGradeReleases(activeSchoolId, (liveReleases) => {
      if (releasesPrimedRef.current) {
        const newlyAdded = liveReleases.filter(
          (r) => !seenReleaseKeysRef.current.has(`${r.key}|${r.createdAt}`),
        );
        if (newlyAdded.length > 0) {
          const relevant =
            activeRole === 'CT' && activeStaffClass
              ? newlyAdded.filter((r) => r.classNames.includes(activeStaffClass))
              : ['HOE', 'HOS', 'PRINCIPAL', 'DEPUTY', 'HOD', 'CT'].includes(activeRole)
                ? newlyAdded
                : [];
          if (relevant.length > 0) {
            const first = relevant[0];
            const label = first.mode === 'combined' ? `${first.term} Combined` : first.exam;
            toast(
              activeRole === 'CT'
                ? `Results released for ${activeStaffClass || first.grade} (${label}). Report forms & merit list are ready.`
                : `Official release published: ${first.grade} (${label}). Releasing form is ready.`,
              'success',
            );
          }
        }
      }
      seenReleaseKeysRef.current = new Set(liveReleases.map((r) => `${r.key}|${r.createdAt}`));
      releasesPrimedRef.current = true;

      setSchool((prev) => {
        if (!prev) return prev;
        if (JSON.stringify(prev.gradeReleases) === JSON.stringify(liveReleases)) return prev;
        const next = { ...prev, gradeReleases: liveReleases };
        schoolRef.current = next;
        saveSchool(next);
        return next;
      });
    });

    const unsubExams = subscribeExams(activeSchoolId, (liveExams) => {
      setSchool((prev) => {
        if (!prev) return prev;
        if (JSON.stringify(prev.exams) === JSON.stringify(liveExams)) return prev;
        const next = { ...prev, exams: liveExams };
        schoolRef.current = next;
        saveSchool(next);
        return next;
      });
    });

    const unsubStudents = subscribeStudents(activeSchoolId, (liveStudents) => {
      setSchool((prev) => {
        if (!prev) return prev;
        const nextClasses = { ...prev.classes };
        liveStudents.forEach((st: Record<string, unknown>) => {
          const cn = String(st.className || '');
          const adm = String(st.adm || st.id || '');
          if (!cn || !adm) return;
          if (!nextClasses[cn]) {
            nextClasses[cn] = { system: 'CBC', pathway: '', subjects: [], students: {}, teacherEmail: '' };
          }
          nextClasses[cn] = {
            ...nextClasses[cn],
            students: {
              ...nextClasses[cn].students,
              [adm]: {
                adm,
                name: String(st.name || adm),
                className: cn,
                parentPhone: String(st.parentPhone || ''),
                assessmentNumber: String(st.assessmentNumber || ''),
                pathway: String(st.pathway || ''),
                stream: String(st.stream || ''),
                marks: (st.marks && typeof st.marks === 'object' ? st.marks : {}) as any,
              },
            },
          };
        });
        if (JSON.stringify(prev.classes) === JSON.stringify(nextClasses)) return prev;
        const next = { ...prev, classes: nextClasses };
        schoolRef.current = next;
        saveSchool(next);
        return next;
      });
    });

    return () => {
      unsubReleases();
      unsubExams();
      unsubStudents();
    };
  }, [activeRole, activeSchoolId, activeStaffClass, toast]);

  const handleUpdateSchool = useCallback(
    (next: SchoolData) => {
      const prev = schoolRef.current;
      schoolRef.current = next;
      setSchool(next);
      saveSchool(next);

      if (!prev || !user || !activeSchoolId || !session) return;

      const schoolId = activeSchoolId;
      const uid = user.uid;
      const role = session.role;

      syncChainRef.current = syncChainRef.current
        .then(() => syncSchoolDiff(prev, next, schoolId, uid, role))
        .catch((err) => {
          console.error('Cloud sync error:', err);
          toast(
            err instanceof Error && err.message.includes('Free daily')
              ? 'Daily cloud quota reached. Changes saved locally on this device.'
              : 'Could not sync one or more changes to Firebase.',
            'error',
          );
        });
    },
    [activeSchoolId, session, toast, user],
  );

  const handleRefreshSchool = useCallback(async () => {
    if (!user || !activeSchoolId || !session) return;
    setLoadingSchool(true);
    try {
      const loaded = await loadSchoolFromCloud(activeSchoolId, session.role);
      setSchool(loaded);
      schoolRef.current = loaded;
      saveSchool(loaded);
      toast('School data refreshed from Firebase.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Refresh failed.', 'error');
    } finally {
      setLoadingSchool(false);
    }
  }, [activeSchoolId, session, toast, user]);

  // Automatic background sync when connectivity returns
  useEffect(() => {
    const onOnline = () => {
      if (user && activeSchoolId && session) {
        toast('Back online — syncing latest school data...', 'info');
        void handleRefreshSchool();
      }
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [activeSchoolId, handleRefreshSchool, session, toast, user]);

  const handleSwitchSchool = useCallback(() => {
    try {
      localStorage.removeItem(LAST_SCHOOL_KEY);
    } catch {
      // ignore
    }
    setActiveSchoolId(null);
    setSession(null);
    setSchool(null);
    schoolRef.current = null;
    setSection('dashboard');
    setSearchQuery('');
    setMobileMenuOpen(false);
    setSubModalOpen(false);
    autoPromptedExpiredRef.current = null;
    if (user) {
      void refreshMemberships(user, false);
    }
  }, [refreshMemberships, user]);

  const handleLogout = useCallback(async () => {
    try {
      localStorage.removeItem(LAST_SCHOOL_KEY);
    } catch {
      // ignore
    }
    clearSession();
    setActiveSchoolId(null);
    setSession(null);
    setSchool(null);
    schoolRef.current = null;
    setSection('dashboard');
    setSearchQuery('');
    setMobileMenuOpen(false);
    setSubModalOpen(false);
    autoPromptedExpiredRef.current = null;
    await signOutFromFirebase();
    toast('Signed out cleanly.', 'info');
  }, [toast]);

  if (!authReady || (user && loadingSchool && !school)) {
    return (
      <div className="min-h-screen bg-[#F7F8FA] flex items-center justify-center p-6">
        <div className="animate-soft-in flex flex-col items-center gap-3.5 text-center">
          <KirwaLogo size="lg" />
          <div>
            <p className="font-display text-lg font-bold tracking-tight text-[#111827]">Kirwa Analytics</p>
            <p className="mt-0.5 text-xs text-[#6B7280]">
              {loadingSchool ? 'Loading your school workspace...' : 'Checking sign-in status...'}
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (!user || !session || !school) {
    return (
      <AuthView
        user={user}
        memberships={memberships}
        loadingMemberships={loadingMemberships}
        onRefreshMemberships={() => (user ? refreshMemberships(user, false) : Promise.resolve())}
        onSelectMembership={(m) => (user ? openSchoolByMembership(user, m) : Promise.resolve())}
        onSchoolCreated={(newSession, createdSchool, createdId) => {
          try {
            localStorage.setItem(LAST_SCHOOL_KEY, createdId);
          } catch {
            // ignore
          }
          setActiveSchoolId(createdId);
          setSession(newSession);
          setSchool(createdSchool);
          schoolRef.current = createdSchool;
          saveSchool(createdSchool);
          setSection('dashboard');
          setMemberships((prev) => [
            ...prev.filter((x) => x.schoolId !== createdId),
            {
              userId: user?.uid || '',
              schoolId: createdId,
              schoolCode: createdSchool.code,
              schoolName: createdSchool.name,
              role: 'HOE',
              status: 'APPROVED',
            },
          ]);
        }}
      />
    );
  }

  const activeNavItem = NAV_ITEMS.find((i) => i.id === section) || NAV_ITEMS[0];

  const groupedNav = visibleNav.reduce<Record<string, NavItem[]>>((acc, item) => {
    if (!acc[item.group]) acc[item.group] = [];
    acc[item.group].push(item);
    return acc;
  }, {});

  const renderContent = () => {
    if (
      subscriptionStatus?.status === 'expired' &&
      section !== 'dashboard' &&
      section !== 'backup'
    ) {
      const isManager = canManageSchool(session.role);
      return (
        <div className="mx-auto max-w-xl rounded-2xl border border-rose-200 bg-white p-8 text-center shadow-sm">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-600">
            <Lock className="h-6 w-6" />
          </div>
          <h2 className="mt-4 font-display text-xl font-semibold text-[#111827]">
            School Subscription Has Ended
          </h2>
          <p className="mt-2 text-sm text-[#4B5563] leading-relaxed">
            Your 1-month free trial or active school days have ended. School account activities are
            temporarily paused until the license is renewed (30 days = KSh 25 per learner).
          </p>
          <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-3">
            {isManager ? (
              <button
                type="button"
                onClick={() => setSubModalOpen(true)}
                className="w-full sm:w-auto rounded-xl bg-[#1E3A8A] px-6 py-2.5 text-sm font-medium text-white shadow-sm transition-colors hover:bg-[#172D6B]"
              >
                Answer Questions &amp; Pay to Unlock
              </button>
            ) : (
              <p className="text-xs font-medium text-rose-700">
                Please notify your Head of School / Principal to complete renewal.
              </p>
            )}
            <button
              type="button"
              onClick={() => setSection('dashboard')}
              className="w-full sm:w-auto rounded-xl border border-[#E4E7EC] bg-white px-5 py-2.5 text-sm font-medium text-[#374151] transition-colors hover:bg-[#F7F8FA]"
            >
              Back to Dashboard
            </button>
          </div>
        </div>
      );
    }

    switch (section) {
      case 'dashboard':
        return (
          <DashboardModule
            school={school}
            session={session}
            searchQuery={searchQuery}
            onNavigate={setSection}
            onOpenSubscription={() => setSubModalOpen(true)}
          />
        );
      case 'intelligence':
        return <IntelligenceModule school={school} session={session} />;
      case 'setup':
        return <SchoolSetupModule school={school} session={session} onUpdate={handleUpdateSchool} />;
      case 'students':
        return <StudentsModule school={school} session={session} onUpdate={handleUpdateSchool} />;
      case 'staff':
        return (
          <StaffAccountsModule
            school={school}
            session={session}
            schoolId={activeSchoolId}
            currentUserId={user?.uid}
            onUpdate={handleUpdateSchool}
          />
        );
      case 'exams':
        return <ExamsModule school={school} session={session} onUpdate={handleUpdateSchool} />;
      case 'examSetter':
        return <ExamSetterModule school={school} session={session} />;
      case 'results':
        return <ResultsModule school={school} session={session} onUpdate={handleUpdateSchool} />;
      case 'reports':
        return <ReportsMeritModule school={school} session={session} onUpdate={handleUpdateSchool} />;
      case 'progressTrends':
        return <ProgressTrendsModule school={school} session={session} />;
      case 'fees':
        return <FeesModule school={school} session={session} onUpdate={handleUpdateSchool} />;
      case 'attendance':
        return <AttendanceModule school={school} session={session} onUpdate={handleUpdateSchool} />;
      case 'payroll':
        return <PayrollModule school={school} session={session} onUpdate={handleUpdateSchool} />;
      case 'discipline':
        return <DisciplineModule school={school} session={session} onUpdate={handleUpdateSchool} />;
      case 'library':
        return <LibraryModule school={school} session={session} onUpdate={handleUpdateSchool} />;
      case 'onlineExams':
        return <OnlineExamsModule school={school} session={session} onUpdate={handleUpdateSchool} />;
      case 'homework':
        return <HomeworkModule school={school} session={session} onUpdate={handleUpdateSchool} />;
      case 'scheme':
        return <SchemeOfWorkModule school={school} session={session} onUpdate={handleUpdateSchool} />;
      case 'competencies':
        return <CompetenciesModule school={school} session={session} onUpdate={handleUpdateSchool} />;
      case 'timetable':
        return <TimetableModule school={school} session={session} onUpdate={handleUpdateSchool} />;
      case 'inventory':
        return <InventoryModule school={school} session={session} onUpdate={handleUpdateSchool} />;
      case 'communication':
        return <CommunicationModule school={school} session={session} onUpdate={handleUpdateSchool} />;
      case 'calendar':
        return <CalendarModule school={school} session={session} onUpdate={handleUpdateSchool} />;
      case 'promotion':
        return <PromotionModule school={school} session={session} onUpdate={handleUpdateSchool} />;
      case 'transfers':
        return <TransfersModule school={school} session={session} onUpdate={handleUpdateSchool} />;
      case 'certificates':
        return <CertificatesModule school={school} session={session} />;
      case 'cards':
        return <CardsPassesModule school={school} session={session} />;
      case 'grading':
        return <GradingSettingsModule school={school} session={session} onUpdate={handleUpdateSchool} />;
      case 'teacherAnalytics':
        return <TeacherAnalyticsModule school={school} />;
      case 'audit':
        return <AuditLogModule school={school} />;
      case 'assistant':
        return <KirwaAIChatModule school={school} session={session} />;
      case 'meet':
        return (
          <KirwaMeetModule
            school={school}
            session={session}
            initialMeetCode={initialMeetCode}
            onConsumeInitialCode={handleConsumeInitialMeetCode}
          />
        );
      case 'network':
        return <NetworkModule />;
      case 'backup':
        return <BackupModule school={school} session={session} onUpdate={handleUpdateSchool} />;
      default:
        return (
          <DashboardModule
            school={school}
            session={session}
            searchQuery={searchQuery}
            onNavigate={setSection}
            onOpenSubscription={() => setSubModalOpen(true)}
          />
        );
    }
  };

  const userInitials = (session.name || session.email || 'U')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');

  return (
    <div className="min-h-screen bg-[#F7F8FA] flex">
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          className="no-print fixed inset-0 z-40 bg-[#0F172A]/45 backdrop-blur-[2px] lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Crisp Light Editorial Sidebar */}
      <aside
        className={`no-print fixed inset-y-0 left-0 z-50 flex w-[264px] flex-col border-r border-[#E4E7EC] bg-white text-[#374151] shadow-xl transition-transform duration-150 ease-out lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 lg:shadow-none ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b border-[#E4E7EC] px-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <KirwaLogo size="sm" tone="teal" />
            <span className="truncate font-display text-[15px] font-bold tracking-tight text-[#111827]">
              Kirwa Analytics
            </span>
          </div>
          <button
            type="button"
            className="rounded-lg p-1.5 text-[#6B7280] transition-colors hover:bg-[#F1F3F6] hover:text-[#111827] lg:hidden"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close navigation menu"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="sidebar-scroll flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {Object.entries(groupedNav).map(([group, items]) => (
            <div key={group}>
              <p className="mb-1.5 px-3 text-[11px] font-semibold tracking-wide text-[#9CA3AF]">
                {group}
              </p>
              <div className="space-y-0.5">
                {items.map((item) => {
                  const Icon = item.icon;
                  const active = section === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setSection(item.id);
                        setSearchQuery('');
                        setMobileMenuOpen(false);
                      }}
                      className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] font-medium select-none touch-manipulation transition-[transform,background-color,color,box-shadow] duration-75 ease-out active:scale-[0.98] whitespace-nowrap ${
                        active
                          ? 'bg-[#1E3A8A] text-white shadow-[0_2px_8px_rgba(30,58,138,0.28)]'
                          : 'text-[#4B5563] hover:bg-[#F1F5F9] hover:text-[#111827]'
                      }`}
                    >
                      <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-[#FDE68A]' : 'text-[#6B7280]'}`} />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="border-t border-[#E4E7EC] bg-[#F9FAFB] p-3.5">
          <div className="mb-3 flex items-center gap-2.5 px-1">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#EFF6FF] text-xs font-bold text-[#1E3A8A] ring-1 ring-[#1E3A8A]/15">
              {userInitials}
            </div>
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-[#111827]">{session.name}</p>
              <p className="truncate text-[11px] text-[#6B7280]">
                {ROLE_LABELS[session.role]} · {school.code}
              </p>
            </div>
          </div>
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={handleSwitchSchool}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#E4E7EC] bg-white px-3 py-2 text-xs font-medium text-[#374151] select-none touch-manipulation transition-[transform,border-color,color] duration-75 active:scale-[0.97] hover:border-[#1E3A8A]/40 hover:text-[#1E3A8A]"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
              Switch / Join School
            </button>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#E4E7EC] bg-white px-3 py-2 text-xs font-medium text-[#4B5563] select-none touch-manipulation transition-[transform,background-color,color] duration-75 active:scale-[0.97] hover:bg-[#F3F4F6] hover:text-[#111827]"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Clean Single-Row Top Bar */}
        <header className="no-print sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-[#E4E7EC] bg-white/90 px-4 backdrop-blur-md sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-xl border border-[#E4E7EC] bg-white p-2 text-[#374151] transition-colors hover:bg-[#F7F8FA] lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <span className="hidden truncate text-[#6B7280] sm:inline">{school.profile.name}</span>
              <span className="hidden text-[#D1D5DB] sm:inline">/</span>
              <span className="truncate font-display font-semibold text-[#111827]">
                {activeNavItem.label}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="relative hidden sm:block">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#9CA3AF]" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  if (section !== 'dashboard') setSection('dashboard');
                }}
                placeholder="Search learners, staff, fees..."
                className="w-48 rounded-xl border border-[#E4E7EC] bg-[#F7F8FA] py-2 pl-8.5 pr-3 text-xs text-[#111827] placeholder:text-[#9CA3AF] transition-colors hover:border-[#CBD5E1] focus:border-[#1E3A8A] focus:bg-white focus:ring-2 focus:ring-[#1E3A8A]/15 focus:outline-none md:w-64"
              />
            </div>
            <PWAInstallButton />
            <button
              type="button"
              onClick={() => void handleRefreshSchool()}
              disabled={loadingSchool}
              title="Refresh data from Firebase"
              className="inline-flex min-h-[38px] items-center justify-center rounded-xl border border-[#E4E7EC] bg-white px-2.5 py-1.5 text-[#374151] select-none touch-manipulation transition-[transform,border-color,background-color] duration-75 active:scale-[0.95] hover:border-[#CBD5E1] hover:bg-[#F7F8FA]"
              aria-label="Refresh from Firebase"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingSchool ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#E4E7EC] bg-white px-3.5 py-1.5 text-xs font-medium text-[#374151] select-none touch-manipulation transition-[transform,border-color,background-color] duration-75 active:scale-[0.96] hover:border-[#CBD5E1] hover:bg-[#F7F8FA] whitespace-nowrap"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1360px] flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-7">
          <div key={section} className="animate-soft-in">
            {renderContent()}
          </div>
        </main>
      </div>
      <SchoolSubscriptionModal
        isOpen={subModalOpen}
        onClose={() => setSubModalOpen(false)}
        school={school}
        session={session}
        onSubscriptionUpdated={(updated) => {
          handleUpdateSchool(updated);
          toast('School subscription activated! All activities are now unlocked.', 'success');
        }}
        initialReason={subscriptionStatus?.status === 'expired' ? 'expired' : 'renew'}
      />
      <OfflineIndicator />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <UIProvider>
        <KirwaApp />
      </UIProvider>
    </ErrorBoundary>
  );
}

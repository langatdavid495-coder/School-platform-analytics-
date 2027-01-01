import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  CheckCircle2,
  CheckSquare,
  Circle,
  ClipboardCheck,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  Lock,
  School,
  Shield,
  ShieldCheck,
  Sparkles,
  Users,
  Wallet,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import eduLibraryBannerImg from '../../assets/images/edu_dashboard_banner_1798832647322.jpg';
import {
  canAccessSection,
  canManageSchool,
  countSchoolLearners,
  getAccessibleClasses,
  getAccessibleStudents,
  getSchoolSubscriptionStatus,
} from '../../lib/storage';
import { NavSection, ROLE_LABELS, SchoolData, SessionIdentity } from '../../types/kirwa';
import { ReleasedDocumentsPanel } from '../ReleasedDocumentsPanel';
import { Button, DataTable, PageHeader, Panel } from '../UI';

export function DashboardModule({
  school,
  session,
  searchQuery,
  onNavigate,
  onOpenSubscription,
}: {
  school: SchoolData;
  session: SessionIdentity;
  searchQuery: string;
  onNavigate: (section: NavSection) => void;
  onOpenSubscription?: () => void;
}) {
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const subStatus = useMemo(() => getSchoolSubscriptionStatus(school), [school]);
  const isManager = canManageSchool(session.role);
  const students = getAccessibleStudents(school, session);
  const classes = getAccessibleClasses(school, session);
  const today = new Date().toISOString().slice(0, 10);
  const todayAtt = school.attendance.filter((a) => a.date === today);
  const feesPaid = school.fees.payments
    .filter((p) =>
      session.role === 'PARENT'
        ? p.adm === session.childAdm
        : session.role === 'LEARNER'
          ? p.adm === session.learnerAdm
          : true,
    )
    .reduce((sum, p) => sum + Number(p.amount || 0), 0);

  const approvedStaffCount = school.staff.filter((s) => s.status === 'APPROVED').length;
  const pendingStaff = school.staff.filter((s) => s.status === 'PENDING').length;

  // Real performance snapshot from the latest exam with recorded marks
  const performanceData = useMemo(() => {
    const classNames = Object.keys(school.classes).filter((cn) => classes.includes(cn));
    const examNames = [...school.exams].reverse().map((e) => e.name);

    for (const examName of examNames) {
      const bars: Array<{ name: string; mean: number; learners: number }> = [];
      for (const cn of classNames) {
        const stList = Object.values(school.classes[cn]?.students || {});
        const learnerMeans: number[] = [];
        for (const st of stList) {
          const subjectMap = st.marks?.[examName];
          if (!subjectMap) continue;
          const pcts = Object.values(subjectMap)
            .map((m) => Number(m.pct))
            .filter((n) => Number.isFinite(n));
          if (pcts.length > 0) {
            learnerMeans.push(pcts.reduce((a, b) => a + b, 0) / pcts.length);
          }
        }
        if (learnerMeans.length > 0) {
          bars.push({
            name: cn,
            mean: Number((learnerMeans.reduce((a, b) => a + b, 0) / learnerMeans.length).toFixed(1)),
            learners: learnerMeans.length,
          });
        }
      }
      if (bars.length > 0) {
        const topMean = Math.max(...bars.map((b) => b.mean));
        return { examName, bars, topMean };
      }
    }
    return { examName: '', bars: [], topMean: 0 };
  }, [classes, school.classes, school.exams]);

  const q = searchQuery.trim().toLowerCase();
  if (q) {
    const matches: Array<[string, string, string, string]> = [];
    students
      .filter((s) => `${s.name} ${s.adm} ${s.className}`.toLowerCase().includes(q))
      .forEach((s) => matches.push([s.name, s.adm, s.className, 'Learner']));
    if (!['LEARNER', 'PARENT'].includes(session.role)) {
      school.staff
        .filter((s) => `${s.name} ${s.email} ${s.role}`.toLowerCase().includes(q))
        .forEach((s) => matches.push([s.name, s.phone || s.email, ROLE_LABELS[s.role], 'Staff']));
      school.fees.payments
        .filter((p) => `${p.name} ${p.adm} ${p.ref}`.toLowerCase().includes(q))
        .forEach((p) =>
          matches.push([p.name, p.adm, `KSh ${p.amount.toLocaleString('en-KE')}`, 'Fee payment']),
        );
    }
    school.homework
      .filter((h) => `${h.title} ${h.className}`.toLowerCase().includes(q))
      .forEach((h) => matches.push([h.title, h.className, h.due || '—', 'Homework']));

    return (
      <div>
        <PageHeader
          title={`Search results for "${searchQuery}"`}
          description={`${matches.length} matching record(s) found in ${school.profile.name}.`}
        />
        <Panel>
          <DataTable
            headers={['Name / Title', 'ADM / Contact', 'Class / Details', 'Type']}
            rows={matches}
            emptyText="No matching records found."
          />
        </Panel>
      </div>
    );
  }

  const allQuickActions: Array<{
    section: NavSection;
    label: string;
    detail: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { section: 'setup', label: 'Add Class / Stream', detail: 'Configure subjects & streams', icon: School },
    { section: 'students', label: 'Register Learner', detail: 'Enroll learners & contacts', icon: Users },
    { section: 'results', label: 'Enter Marks', detail: 'Score sheets & auto-grades', icon: BarChart3 },
    { section: 'reports', label: 'Reports & Merit', detail: 'Broadsheets & release forms', icon: FileSpreadsheet },
    { section: 'fees', label: 'Record Fee Payment', detail: 'M-Pesa, cash & receipts', icon: Wallet },
    { section: 'attendance', label: 'Mark Attendance', detail: 'Daily class register', icon: CheckSquare },
    { section: 'onlineExams', label: 'Online Exams', detail: 'Auto-graded assessments', icon: FileText },
    { section: 'homework', label: 'Homework PDFs', detail: 'Distribute & grade work', icon: BookOpen },
    { section: 'scheme', label: 'Scheme of Work', detail: 'Term lesson planning', icon: GraduationCap },
  ];
  const quickActions = allQuickActions.filter((a) => canAccessSection(session.role, a.section));

  const allSetupSteps: Array<{
    label: string;
    detail: string;
    done: boolean;
    section: NavSection;
  }> = [
    {
      label: 'Add your classes and subjects',
      detail: 'Set up CBC/CBE or 8-4-4 streams to unlock mark sheets.',
      done: Object.keys(school.classes).length > 0,
      section: 'setup',
    },
    {
      label: 'Register your learners',
      detail: 'Add admission numbers and parent phone numbers for SMS alerts.',
      done: students.length > 0,
      section: 'students',
    },
    {
      label: 'Create an assessment cycle',
      detail: 'Schedule opener, mid-term, or end-term exams.',
      done: school.exams.length > 0,
      section: 'exams',
    },
    {
      label: 'Enter marks and publish reports',
      detail: 'Assemble report forms, merit broadsheets, and release forms.',
      done: school.gradeReleases.length > 0,
      section: 'reports',
    },
  ];
  const setupSteps = allSetupSteps.filter((step) => canAccessSection(session.role, step.section));

  const firstName = (session.name || '').split(/\s+/)[0] || 'Welcome';

  const metrics: Array<{
    label: string;
    value: string | number;
    meta?: string;
    icon: React.ComponentType<{ className?: string }>;
    accent?: boolean;
  }> = [
    { label: 'Learners', value: students.length.toLocaleString('en-KE'), icon: Users },
    { label: 'Classes', value: classes.length, icon: School },
    {
      label: 'Approved Staff',
      value: approvedStaffCount,
      meta: pendingStaff ? `${pendingStaff} pending review` : 'All verified',
      icon: Shield,
    },
    {
      label: 'Assessments',
      value: school.exams.length + school.onlineExams.length,
      meta: school.exams.length
        ? `${school.exams.length} exam cycle${school.exams.length === 1 ? '' : 's'}`
        : 'Ready to schedule',
      icon: ClipboardCheck,
    },
    {
      label: 'Fees Recorded',
      value: `KSh ${feesPaid.toLocaleString('en-KE')}`,
      icon: Wallet,
      accent: true,
    },
    { label: 'Attendance Today', value: todayAtt.length, icon: CheckSquare },
  ];

  return (
    <div className="space-y-6">
      {/* Split Editorial Educational Hero */}
      <section className="overflow-hidden rounded-2xl border border-[#E4E7EC] bg-white grid grid-cols-1 lg:grid-cols-12 items-stretch">
        <div className="flex flex-col justify-between bg-[#1E3A8A] p-6 text-white sm:p-8 lg:col-span-6 xl:col-span-5">
          <div>
            <p className="text-xs font-medium text-[#FDE68A]">
              {firstName} · {ROLE_LABELS[session.role]}
            </p>
            <h1
              className="mt-2 font-display font-bold leading-[1.1] tracking-tight text-white text-balance"
              style={{ fontSize: 'clamp(1.65rem, 2.7vw, 2.25rem)' }}
            >
              {school.profile.name || school.name}
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-blue-100">
              {school.profile.motto || 'Academic performance, assessment, and live school analytics'}
            </p>
            <p className="mt-2 text-xs text-blue-200/90 font-mono tabular-nums">
              {school.profile.term} · Code {school.code}
            </p>

            {school.locked && (
              <p className="mt-4 inline-flex items-center gap-1.5 text-xs font-medium text-[#FDE68A]">
                <Lock className="h-3.5 w-3.5" />
                Marks entry is currently locked
              </p>
            )}
          </div>

          <div className="mt-7 flex flex-wrap items-center gap-2.5">
            {canAccessSection(session.role, 'results') && (
              <Button
                variant="primary"
                onClick={() => onNavigate('results')}
                className="bg-white text-[#1E3A8A] hover:bg-blue-50 shadow-none font-semibold"
              >
                Enter Marks
              </Button>
            )}
            {canAccessSection(session.role, 'reports') && (
              <Button
                variant="secondary"
                onClick={() => onNavigate('reports')}
                className="border-white/25 bg-white/10 text-white hover:bg-white/20 hover:border-white/40"
              >
                <FileSpreadsheet className="h-4 w-4" />
                Reports
              </Button>
            )}
            {isManager && onOpenSubscription && (
              <Button
                variant="secondary"
                onClick={onOpenSubscription}
                className="border-[#FDE68A]/40 bg-[#D97706]/25 text-[#FEF3C7] hover:bg-[#D97706]/40"
              >
                <Wallet className="h-4 w-4" />
                License &amp; Rates
              </Button>
            )}
          </div>
        </div>

        {/* Unobstructed Educational Library Landscape */}
        <div className="relative min-h-[210px] sm:min-h-[250px] lg:min-h-0 lg:col-span-6 xl:col-span-7 bg-gradient-to-br from-[#172D6B] to-[#0F172A] overflow-hidden">
          {!heroImgFailed ? (
            <img
              src={eduLibraryBannerImg}
              alt="Students studying together inside a sunlit modern school library with textbooks and globe"
              referrerPolicy="no-referrer"
              onError={() => setHeroImgFailed(true)}
              className="h-full w-full object-cover object-center lg:absolute lg:inset-0"
            />
          ) : (
            <div className="flex h-full min-h-[210px] flex-col items-center justify-center p-6 text-center text-white/90">
              <GraduationCap className="h-10 w-10 text-[#FDE68A]" />
              <p className="mt-2 font-display text-sm font-semibold">
                {school.profile.name || school.name}
              </p>
            </div>
          )}
          <div
            className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-[#0F172A]/60 to-transparent"
            aria-hidden="true"
          />
          <p className="pointer-events-none absolute bottom-3 left-4 text-[11px] font-medium text-white/95">
            CBC/CBE &amp; 8-4-4 Academic Excellence
          </p>
        </div>
      </section>

      {/* Subscription & License Status Banner */}
      {subStatus.status === 'expired' && (
        <div className="flex flex-col gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 sm:flex-row sm:items-center sm:justify-between animate-soft-in">
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-rose-100 p-2 text-rose-700 shrink-0">
              <Lock className="h-5 w-5" />
            </div>
            <div>
              <p className="font-display text-sm font-semibold text-rose-950">
                School License &amp; Free Trial Expired
              </p>
              <p className="mt-0.5 text-xs text-rose-800 leading-relaxed">
                Your 30-day free trial or license period has concluded. Renew now with our ratio-based
                holiday-exempt rate (30 days = KSh 25/learner) to unlock all school activities.
              </p>
            </div>
          </div>
          {isManager && onOpenSubscription ? (
            <Button
              variant="primary"
              size="sm"
              onClick={onOpenSubscription}
              className="bg-rose-700 hover:bg-rose-800 text-white shrink-0 font-medium"
            >
              Renew &amp; Unlock License
            </Button>
          ) : (
            <p className="text-xs text-rose-700 italic shrink-0">
              Contact Head of Examination / Principal to renew.
            </p>
          )}
        </div>
      )}

      {subStatus.status === 'trial' && (
        <div className="flex flex-col gap-3 rounded-2xl border border-[#BFDBFE] bg-[#EFF6FF] px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-white p-2 text-[#1E3A8A] shrink-0 border border-[#DBEAFE]">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <p className="font-display text-xs font-semibold text-[#1E3A8A]">
                1-Month Free Trial Active · {subStatus.daysRemaining} days remaining
              </p>
              <p className="text-[11px] text-[#334155]">
                All school activities unlocked until{' '}
                {new Date(subStatus.expiresAt).toLocaleDateString('en-KE', {
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric',
                })}
                . You can renew early to cover next term smoothly.
              </p>
            </div>
          </div>
          {isManager && onOpenSubscription && (
            <Button
              variant="secondary"
              size="sm"
              onClick={onOpenSubscription}
              className="border-[#93C5FD] text-[#1E3A8A] hover:bg-white shrink-0 text-xs"
            >
              View Rates &amp; Extend
            </Button>
          )}
        </div>
      )}

      {subStatus.status === 'active' && (
        <div className="flex flex-col gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/70 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-white p-2 text-emerald-700 shrink-0 border border-emerald-200">
              <ShieldCheck className="h-4 w-4" />
            </div>
            <div>
              <p className="font-display text-xs font-semibold text-emerald-950">
                School License Active · {subStatus.daysRemaining} days remaining
              </p>
              <p className="text-[11px] text-emerald-800">
                Valid until{' '}
                {new Date(subStatus.expiresAt).toLocaleDateString('en-KE', {
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric',
                })}{' '}
                · covering{' '}
                {school.subscription?.lastPayment?.learnerCount || countSchoolLearners(school)}{' '}
                learners.
              </p>
            </div>
          </div>
          {isManager && onOpenSubscription && (
            <Button
              variant="secondary"
              size="sm"
              onClick={onOpenSubscription}
              className="border-emerald-300 text-emerald-800 hover:bg-white shrink-0 text-xs"
            >
              Extend Period
            </Button>
          )}
        </div>
      )}

      {session.role === 'HOE' && pendingStaff > 0 && (
        <div className="flex flex-col gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="font-display text-sm font-semibold text-amber-950">
              {pendingStaff} staff account request{pendingStaff === 1 ? '' : 's'} waiting for approval
            </p>
            <p className="mt-0.5 text-xs text-amber-900">
              Review pending accounts and approve their selected role so their workspace opens automatically.
            </p>
          </div>
          <Button variant="secondary" size="sm" onClick={() => onNavigate('staff')}>
            Review Requests
          </Button>
        </div>
      )}

      {/* Unified Hairline-Divided KPI Strip */}
      <section className="overflow-hidden rounded-2xl border border-[#E4E7EC] bg-white">
        <div className="grid grid-cols-2 divide-x divide-y divide-[#F1F3F6] sm:grid-cols-3 lg:grid-cols-6 lg:divide-y-0">
          {metrics.map((m) => {
            const Icon = m.icon;
            return (
              <div key={m.label} className="p-4 sm:p-5 flex flex-col justify-between">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[#6B7280]">{m.label}</span>
                  <Icon
                    className={`h-3.5 w-3.5 shrink-0 ${
                      m.accent ? 'text-[#D97706]' : 'text-[#1E3A8A]/70'
                    }`}
                  />
                </div>
                <p className="mt-3 font-display text-xl sm:text-2xl font-bold tracking-tight text-[#111827] tabular-nums truncate">
                  {m.value}
                </p>
                {m.meta && (
                  <p className="mt-1 text-[11px] text-[#6B7280] truncate">{m.meta}</p>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Automatic Released Documents */}
      {['CT', 'HOE', 'HOS', 'PRINCIPAL'].includes(session.role) && (
        <ReleasedDocumentsPanel school={school} session={session} />
      )}

      {/* Analytics Chart + Announcements */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Panel
          title={performanceData.bars.length > 0 ? 'Class Mean Performance' : 'Getting Started'}
          subtitle={
            performanceData.bars.length > 0
              ? `Latest marks · ${performanceData.examName} (top class highlighted in gold)`
              : 'Complete these steps to launch your school analytics'
          }
          className="lg:col-span-2"
          actions={
            performanceData.bars.length > 0 && canAccessSection(session.role, 'reports') ? (
              <Button variant="ghost" size="sm" onClick={() => onNavigate('reports')}>
                View Merit Lists
              </Button>
            ) : undefined
          }
        >
          {performanceData.bars.length > 0 ? (
            <div className="h-[270px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={performanceData.bars}
                  margin={{ top: 10, right: 12, left: -12, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" vertical={false} />
                  <XAxis
                    dataKey="name"
                    tick={{ fill: '#374151', fontSize: 12 }}
                    axisLine={{ stroke: '#D1D5DB' }}
                    tickLine={false}
                  />
                  <YAxis
                    domain={[0, 100]}
                    tick={{ fill: '#6B7280', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v: number) => `${v}%`}
                  />
                  <Tooltip
                    cursor={{ fill: '#F1F5F9' }}
                    contentStyle={{
                      borderRadius: '10px',
                      border: '1px solid #E4E7EC',
                      backgroundColor: '#111827',
                      color: '#FFFFFF',
                      fontSize: '12px',
                    }}
                    itemStyle={{ color: '#FDE68A' }}
                    labelStyle={{ color: '#E5E7EB', fontWeight: 600 }}
                    formatter={(value: unknown) => [`${value}%`, 'Class Mean']}
                  />
                  <Bar dataKey="mean" radius={[6, 6, 0, 0]} maxBarSize={52}>
                    {performanceData.bars.map((entry) => (
                      <Cell
                        key={entry.name}
                        fill={
                          entry.mean === performanceData.topMean && performanceData.bars.length > 1
                            ? '#D97706'
                            : '#1E3A8A'
                        }
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="divide-y divide-[#F1F3F6]">
              {setupSteps.map((step) => (
                <button
                  key={step.section}
                  type="button"
                  onClick={() => onNavigate(step.section)}
                  className="group flex w-full items-center justify-between gap-4 py-3.5 text-left transition-colors first:pt-1 last:pb-1 hover:bg-[#F7F8FA] -mx-2 px-2 rounded-xl"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    {step.done ? (
                      <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                    ) : (
                      <Circle className="mt-0.5 h-5 w-5 shrink-0 text-[#D1D5DB]" />
                    )}
                    <div className="min-w-0">
                      <p
                        className={`text-sm font-medium ${
                          step.done ? 'text-[#9CA3AF] line-through' : 'text-[#111827]'
                        }`}
                      >
                        {step.label}
                      </p>
                      <p className="mt-0.5 text-xs text-[#6B7280]">{step.detail}</p>
                    </div>
                  </div>
                  <ArrowRight className="h-4 w-4 shrink-0 text-[#9CA3AF] transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-[#1E3A8A]" />
                </button>
              ))}
            </div>
          )}
        </Panel>

        <Panel
          title="School Notices"
          subtitle="Latest announcements"
          actions={
            canAccessSection(session.role, 'communication') ? (
              <Button variant="ghost" size="sm" onClick={() => onNavigate('communication')}>
                Manage
              </Button>
            ) : undefined
          }
        >
          {school.announcements.length === 0 ? (
            <div className="rounded-xl bg-[#F7F8FA] px-4 py-10 text-center">
              <p className="text-xs font-medium text-[#4B5563]">No announcements published yet.</p>
              {canAccessSection(session.role, 'communication') && (
                <button
                  type="button"
                  onClick={() => onNavigate('communication')}
                  className="mt-2 text-xs font-semibold text-[#1E3A8A] hover:underline"
                >
                  Post your first notice
                </button>
              )}
            </div>
          ) : (
            <ul className="divide-y divide-[#F1F3F6]">
              {school.announcements
                .slice(-5)
                .reverse()
                .map((a) => (
                  <li key={a.id} className="py-3 first:pt-0 last:pb-0">
                    <p className="text-sm leading-snug text-[#111827]">{a.message}</p>
                    <p className="mt-1 text-xs text-[#6B7280]">
                      {a.audience} · {new Date(a.at).toLocaleDateString()}
                    </p>
                  </li>
                ))}
            </ul>
          )}
        </Panel>
      </div>

      {/* Quick Actions Grid */}
      <Panel title="Quick Actions" subtitle={`Direct tools for ${ROLE_LABELS[session.role]}`}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {quickActions.map((a) => {
            const Icon = a.icon;
            return (
              <button
                key={a.section}
                type="button"
                onClick={() => onNavigate(a.section)}
                className="group flex items-center justify-between gap-3 rounded-xl border border-[#E4E7EC] bg-white px-4 py-3.5 text-left select-none touch-manipulation transition-[transform,border-color,background-color] duration-75 ease-out active:scale-[0.98] hover:border-[#1E3A8A] hover:bg-[#F8FAFC]"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#EFF6FF] text-[#1E3A8A] transition-colors group-hover:bg-[#1E3A8A] group-hover:text-white">
                    <Icon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-[#111827]">{a.label}</p>
                    <p className="truncate text-xs text-[#6B7280]">{a.detail}</p>
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 shrink-0 text-[#9CA3AF] transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-[#1E3A8A]" />
              </button>
            );
          })}
        </div>
      </Panel>
    </div>
  );
}

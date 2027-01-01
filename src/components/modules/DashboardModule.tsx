import React, { useMemo } from 'react';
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
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import libraryBannerImg from '../../assets/images/dashboard_school_banner_1798520155097.jpg';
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
import { Button, DataTable, PageHeader, Panel, StatCard } from '../UI';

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
        return { examName, bars };
      }
    }
    return { examName: '', bars: [] };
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
    { section: 'fees', label: 'Record Fee Payment', detail: 'M-PESA, cash & receipts', icon: Wallet },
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

  return (
    <div className="space-y-6">
      {/* Editorial School Hero Banner */}
      <section className="relative overflow-hidden rounded-2xl bg-[#0B1D2E] shadow-[0_8px_30px_rgba(11,29,46,0.12)]">
        <img
          src={libraryBannerImg}
          alt="Sunlit modern school library"
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full object-cover object-center"
        />
        <div
          className="absolute inset-0 bg-gradient-to-r from-[#071522]/94 via-[#0B1D2E]/82 to-[#0B1D2E]/32"
          aria-hidden="true"
        />
        <div className="relative z-10 flex flex-col gap-5 p-6 sm:p-8 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl text-white">
            <p className="text-xs font-medium text-[#A9DDE7]">
              Welcome back, {firstName} · {ROLE_LABELS[session.role]}
            </p>
            <h1
              className="mt-1.5 font-display font-semibold tracking-tight text-white text-balance"
              style={{ fontSize: 'clamp(1.6rem, 2.8vw, 2.25rem)' }}
            >
              {school.profile.name || school.name}
            </h1>
            <p className="mt-2 text-sm text-slate-200">
              {[
                school.profile.motto || 'Academic performance, assessment, and school operations',
                school.profile.term,
                `Code: ${school.code}`,
              ].join(' · ')}
            </p>
            {school.locked && (
              <p className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-amber-200">
                <Lock className="h-3.5 w-3.5" />
                Marks entry is currently locked
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {canAccessSection(session.role, 'results') && (
              <Button
                variant="primary"
                onClick={() => onNavigate('results')}
                className="bg-white text-[#0B1D2E] hover:bg-slate-100 shadow-sm"
              >
                Enter Marks
              </Button>
            )}
            {canAccessSection(session.role, 'reports') && (
              <Button
                variant="secondary"
                onClick={() => onNavigate('reports')}
                className="border-white/25 bg-white/12 text-white backdrop-blur-sm hover:border-white/40 hover:bg-white/20"
              >
                <FileSpreadsheet className="h-4 w-4" />
                Reports &amp; Release
              </Button>
            )}
            {isManager && onOpenSubscription && (
              <Button
                variant="secondary"
                onClick={onOpenSubscription}
                className="border-white/25 bg-white/12 text-white backdrop-blur-sm hover:border-white/40 hover:bg-white/20"
              >
                <Wallet className="h-4 w-4" />
                License &amp; Rates
              </Button>
            )}
          </div>
        </div>
      </section>

      {/* Subscription & License Status Banner */}
      {subStatus.status === 'expired' && (
        <div className="flex flex-col gap-3 rounded-2xl border border-rose-300 bg-rose-50/95 px-5 py-4 shadow-[0_1px_3px_rgba(11,29,46,0.03)] sm:flex-row sm:items-center sm:justify-between animate-soft-in">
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
              className="bg-rose-600 hover:bg-rose-700 text-white shrink-0 font-medium shadow-sm"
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
        <div className="flex flex-col gap-3 rounded-2xl border border-sky-200 bg-sky-50/80 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-sky-100 p-2 text-[#0B6B7C] shrink-0">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <p className="font-display text-xs font-semibold text-sky-950">
                1-Month Free Trial Active · {subStatus.daysRemaining} days remaining
              </p>
              <p className="text-[11px] text-sky-800">
                All school activities unlocked until{' '}
                {new Date(subStatus.expiresAt).toLocaleDateString('en-KE', {
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric',
                })}
                . You can renew early to cover holidays and next term smoothly.
              </p>
            </div>
          </div>
          {isManager && onOpenSubscription && (
            <Button
              variant="secondary"
              size="sm"
              onClick={onOpenSubscription}
              className="border-sky-300 text-[#0B6B7C] hover:bg-sky-100/70 shrink-0 text-xs"
            >
              View Rates &amp; Extend
            </Button>
          )}
        </div>
      )}

      {subStatus.status === 'active' && (
        <div className="flex flex-col gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/70 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-emerald-100 p-2 text-emerald-700 shrink-0">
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
                (covering {school.subscription?.lastPayment?.learnerCount || countSchoolLearners(school)} learners).
              </p>
            </div>
          </div>
          {isManager && onOpenSubscription && (
            <Button
              variant="secondary"
              size="sm"
              onClick={onOpenSubscription}
              className="border-emerald-300 text-emerald-800 hover:bg-emerald-100/70 shrink-0 text-xs"
            >
              Extend Period
            </Button>
          )}
        </div>
      )}

      {session.role === 'HOE' && pendingStaff > 0 && (
        <div className="flex flex-col gap-3 rounded-2xl border border-amber-200 bg-amber-50/90 px-5 py-4 shadow-[0_1px_3px_rgba(11,29,46,0.03)] sm:flex-row sm:items-center sm:justify-between">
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

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3.5 sm:gap-4 lg:grid-cols-3 xl:grid-cols-6">
        <StatCard label="Learners" value={students.length} icon={Users} />
        <StatCard label="Classes" value={classes.length} icon={School} />
        <StatCard
          label="Approved Staff"
          value={approvedStaffCount}
          meta={pendingStaff ? `${pendingStaff} pending review` : undefined}
          icon={Shield}
        />
        <StatCard
          label="Assessments"
          value={school.exams.length + school.onlineExams.length}
          meta={school.exams.length ? `${school.exams.length} exam cycle${school.exams.length === 1 ? '' : 's'}` : undefined}
          icon={ClipboardCheck}
        />
        <StatCard
          label="Fees Recorded"
          value={`KSh ${feesPaid.toLocaleString('en-KE')}`}
          icon={Wallet}
        />
        <StatCard label="Attendance Today" value={todayAtt.length} icon={CheckSquare} />
      </div>

      {/* Automatic Released Documents: Report Forms & Merit List (CT) · Releasing Forms (HOE/HOS/Principal) */}
      {['CT', 'HOE', 'HOS', 'PRINCIPAL'].includes(session.role) && (
        <ReleasedDocumentsPanel school={school} session={session} />
      )}

      {/* Middle Row: Real Performance Chart OR Setup Checklist + Announcements */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Panel
          title={performanceData.bars.length > 0 ? 'Class Mean Performance' : 'Getting Started'}
          subtitle={
            performanceData.bars.length > 0
              ? `Latest recorded marks · ${performanceData.examName}`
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
            <div className="h-[260px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={performanceData.bars}
                  margin={{ top: 8, right: 12, left: -12, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis
                    dataKey="name"
                    tick={{ fill: '#475569', fontSize: 12 }}
                    axisLine={{ stroke: '#CBD5E1' }}
                    tickLine={false}
                  />
                  <YAxis
                    domain={[0, 100]}
                    tick={{ fill: '#64748B', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v: number) => `${v}%`}
                  />
                  <Tooltip
                    cursor={{ fill: '#F1F5F9' }}
                    contentStyle={{
                      borderRadius: '12px',
                      border: '1px solid #E2E8F0',
                      boxShadow: '0 10px 24px rgba(11,29,46,0.08)',
                      fontSize: '12px',
                    }}
                    formatter={(value: unknown) => [`${value}%`, 'Class Mean']}
                  />
                  <Bar
                    dataKey="mean"
                    fill="#0B6B7C"
                    radius={[8, 8, 0, 0]}
                    maxBarSize={48}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {setupSteps.map((step) => (
                <button
                  key={step.section}
                  type="button"
                  onClick={() => onNavigate(step.section)}
                  className="group flex w-full items-center justify-between gap-4 py-3.5 text-left transition-colors first:pt-1 last:pb-1 hover:bg-[#F8FAFC] -mx-2 px-2 rounded-xl"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    {step.done ? (
                      <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                    ) : (
                      <Circle className="mt-0.5 h-5 w-5 shrink-0 text-slate-300" />
                    )}
                    <div className="min-w-0">
                      <p
                        className={`text-sm font-medium ${
                          step.done ? 'text-slate-500 line-through' : 'text-[#0B1D2E]'
                        }`}
                      >
                        {step.label}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500">{step.detail}</p>
                    </div>
                  </div>
                  <ArrowRight className="h-4 w-4 shrink-0 text-slate-400 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-[#0B6B7C]" />
                </button>
              ))}
            </div>
          )}
        </Panel>

        <Panel
          title="Announcements"
          subtitle="Latest school notices"
          actions={
            canAccessSection(session.role, 'communication') ? (
              <Button variant="ghost" size="sm" onClick={() => onNavigate('communication')}>
                Manage
              </Button>
            ) : undefined
          }
        >
          {school.announcements.length === 0 ? (
            <div className="rounded-xl bg-[#F8FAFC] px-4 py-8 text-center">
              <p className="text-xs font-medium text-slate-600">No announcements published yet.</p>
              {canAccessSection(session.role, 'communication') && (
                <button
                  type="button"
                  onClick={() => onNavigate('communication')}
                  className="mt-2 text-xs font-semibold text-[#0B6B7C] hover:underline"
                >
                  Post your first notice
                </button>
              )}
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {school.announcements
                .slice(-5)
                .reverse()
                .map((a) => (
                  <li key={a.id} className="py-3 first:pt-0 last:pb-0">
                    <p className="text-sm leading-snug text-[#0B1D2E]">{a.message}</p>
                    <p className="mt-1 text-xs text-slate-500">
                      {a.audience} · {new Date(a.at).toLocaleDateString()}
                    </p>
                  </li>
                ))}
            </ul>
          )}
        </Panel>
      </div>

      {/* Quick Actions Grid */}
      <Panel title="Quick Actions" subtitle={`Shortcuts available for ${ROLE_LABELS[session.role]}`}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {quickActions.map((a) => {
            const Icon = a.icon;
            return (
              <button
                key={a.section}
                type="button"
                onClick={() => onNavigate(a.section)}
                className="group flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-[#F8FAFC] px-4 py-3.5 text-left transition-all duration-150 hover:border-[#0B6B7C] hover:bg-white hover:shadow-[0_4px_14px_rgba(11,107,124,0.08)]"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-[#0B6B7C] shadow-[0_1px_2px_rgba(11,29,46,0.06)] ring-1 ring-slate-200/70 transition-colors group-hover:bg-[#0B6B7C] group-hover:text-white group-hover:ring-[#0B6B7C]">
                    <Icon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-[#0B1D2E]">{a.label}</p>
                    <p className="truncate text-xs text-slate-500">{a.detail}</p>
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 shrink-0 text-slate-400 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-[#0B6B7C]" />
              </button>
            );
          })}
        </div>
      </Panel>
    </div>
  );
}

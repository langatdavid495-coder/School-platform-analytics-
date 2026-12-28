import { ArrowRight, Lock } from 'lucide-react';
import { canAccessSection, getAccessibleClasses, getAccessibleStudents } from '../../lib/storage';
import { NavSection, ROLE_LABELS, SchoolData, SessionIdentity } from '../../types/kirwa';
import { Button, DataTable, PageHeader, Panel, StatCard } from '../UI';

export function DashboardModule({
  school,
  session,
  searchQuery,
  onNavigate,
}: {
  school: SchoolData;
  session: SessionIdentity;
  searchQuery: string;
  onNavigate: (section: NavSection) => void;
}) {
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

  const pendingStaff = school.staff.filter((s) => s.status === 'PENDING').length;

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

  const allQuickActions: Array<{ section: NavSection; label: string }> = [
    { section: 'setup', label: 'Add Class / Stream' },
    { section: 'students', label: 'Register Learner' },
    { section: 'results', label: 'Enter Marks' },
    { section: 'reports', label: 'Reports & Merit Lists' },
    { section: 'fees', label: 'Record Fee Payment' },
    { section: 'attendance', label: 'Mark Attendance' },
    { section: 'onlineExams', label: 'Online Exams' },
    { section: 'homework', label: 'Homework PDFs' },
    { section: 'scheme', label: 'Scheme of Work' },
  ];
  const quickActions = allQuickActions.filter((a) => canAccessSection(session.role, a.section));

  return (
    <div className="space-y-6">
      <PageHeader
        title={school.profile.name || school.name}
        description={[
          school.profile.motto || 'School management, assessment, and performance workspace',
          school.profile.term,
          `Code: ${school.code}`,
        ].join(' · ')}
        actions={
          school.locked ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-800">
              <Lock className="h-3.5 w-3.5" />
              Marks entry locked
            </span>
          ) : undefined
        }
      />

      {session.role === 'HOE' && pendingStaff > 0 && (
        <div className="flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-semibold text-amber-950">
              {pendingStaff} staff account request{pendingStaff === 1 ? '' : 's'} waiting for approval
            </p>
            <p className="text-xs text-amber-800">
              Review pending accounts and assign roles before they can access school records.
            </p>
          </div>
          <Button variant="secondary" size="sm" onClick={() => onNavigate('staff')}>
            Review Requests
          </Button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-6">
        <StatCard label="Learners" value={students.length} />
        <StatCard label="Classes" value={classes.length} />
        <StatCard
          label="Staff"
          value={school.staff.filter((s) => s.status === 'APPROVED').length}
          meta={pendingStaff ? `${pendingStaff} pending` : undefined}
        />
        <StatCard
          label="Assessments"
          value={school.exams.length + school.onlineExams.length}
        />
        <StatCard
          label="Fees Recorded"
          value={`KSh ${feesPaid.toLocaleString('en-KE')}`}
        />
        <StatCard label="Attendance Today" value={todayAtt.length} />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Panel
          title="Quick Actions"
          subtitle={`Signed in as ${ROLE_LABELS[session.role]}`}
          className="lg:col-span-2"
        >
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {quickActions.map((a) => (
              <button
                key={a.section}
                type="button"
                onClick={() => onNavigate(a.section)}
                className="flex min-h-[46px] items-center justify-between rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-left text-sm font-medium text-[#0F1F33] transition-colors hover:border-[#0F627A] hover:bg-white"
              >
                <span className="truncate">{a.label}</span>
                <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" />
              </button>
            ))}
          </div>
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
            <p className="text-xs text-slate-500">No announcements published yet.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {school.announcements
                .slice(-5)
                .reverse()
                .map((a) => (
                  <li key={a.id} className="py-2.5 first:pt-0 last:pb-0">
                    <p className="text-sm leading-snug text-slate-800">{a.message}</p>
                    <p className="mt-1 text-xs text-slate-500">
                      {a.audience} · {new Date(a.at).toLocaleDateString()}
                    </p>
                  </li>
                ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}

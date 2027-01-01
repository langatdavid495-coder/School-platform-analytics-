import {
  computeCohortRows,
  getClassTeacherName,
  systemLabel,
  type ComputedLearnerRow,
} from './grading';
import {
  calculateSubscriptionBreakdown,
  getAccessibleClasses,
  getAccessibleStudents,
  getSchoolLearnerBreakdown,
  getSchoolSubscriptionStatus,
} from './storage';
import { ROLE_LABELS, type CurriculumSystem, type SchoolData, type SessionIdentity } from '../types/kirwa';

export interface LocalKirwaReplyInput {
  prompt: string;
  school: SchoolData;
  session: SessionIdentity;
  attachmentName?: string;
}

const FINANCE_ROLES = new Set(['HOE', 'HOS', 'PRINCIPAL', 'DEPUTY', 'BURSAR', 'SECRETARY']);
const PAYROLL_ROLES = new Set(['HOE', 'HOS', 'PRINCIPAL', 'DEPUTY', 'BURSAR']);
const ADMIN_STAFF_ROLES = new Set(['HOE', 'HOS', 'PRINCIPAL', 'DEPUTY', 'HOD', 'CT', 'TR', 'BURSAR', 'LIBRARIAN', 'SECRETARY']);

function fmtKes(value: number): string {
  return `KSh ${Math.round(Number(value) || 0).toLocaleString('en-KE')}`;
}

function fmtPct(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  return `${Math.round(value * 10) / 10}%`;
}

function meanOf(values: number[]): number | null {
  if (!values.length) return null;
  return Math.round((values.reduce((sum, v) => sum + v, 0) / values.length) * 10) / 10;
}

function latestExamName(school: SchoolData): string | null {
  const exams = [...(school.exams || [])];
  if (!exams.length) return null;
  exams.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  return exams[0]?.name || null;
}

interface ClassAnalytics {
  className: string;
  system: CurriculumSystem;
  teacher: string;
  learnerCount: number;
  assessedCount: number;
  meanPct: number | null;
  greenCount: number;
  yellowCount: number;
  grayCount: number;
  rows: ComputedLearnerRow[];
  subjects: string[];
}

function analyzeAccessibleClasses(
  school: SchoolData,
  session: SessionIdentity,
  examName: string | null,
): ClassAnalytics[] {
  const classes = getAccessibleClasses(school, session);
  const examArg = examName ? [examName] : [];

  return classes.map((className) => {
    const cls = school.classes?.[className];
    const system: CurriculumSystem = cls?.system === '844' ? '844' : 'CBC';
    const { rows, subjects } = computeCohortRows(school, [className], examArg);
    const assessed = rows.filter((r) => typeof r.overall === 'number' && Number.isFinite(r.overall));
    const green = assessed.filter((r) => (r.overall ?? 0) >= 75);
    const yellow = assessed.filter((r) => (r.overall ?? 0) >= 50 && (r.overall ?? 0) < 75);
    const gray = assessed.filter((r) => (r.overall ?? 0) < 50);

    return {
      className,
      system,
      teacher: getClassTeacherName(school, className),
      learnerCount: rows.length,
      assessedCount: assessed.length,
      meanPct: meanOf(assessed.map((r) => r.overall as number)),
      greenCount: green.length,
      yellowCount: yellow.length,
      grayCount: gray.length,
      rows: assessed,
      subjects,
    };
  });
}

function computeSubjectBreakdown(
  analytics: ClassAnalytics[],
): Array<{ subject: string; system: CurriculumSystem; meanPct: number; entries: number; below50: number }> {
  const buckets = new Map<string, { subject: string; system: CurriculumSystem; scores: number[] }>();

  for (const cls of analytics) {
    for (const row of cls.rows) {
      for (const sm of row.subjectMarks) {
        if (typeof sm.pct !== 'number' || !Number.isFinite(sm.pct)) continue;
        const key = `${cls.system}::${sm.sub.trim().toLowerCase()}`;
        const existing = buckets.get(key) || { subject: sm.sub.trim(), system: cls.system, scores: [] };
        existing.scores.push(sm.pct);
        buckets.set(key, existing);
      }
    }
  }

  return Array.from(buckets.values())
    .map((item) => ({
      subject: item.subject,
      system: item.system,
      meanPct: meanOf(item.scores) ?? 0,
      entries: item.scores.length,
      below50: item.scores.filter((s) => s < 50).length,
    }))
    .sort((a, b) => a.system.localeCompare(b.system) || b.meanPct - a.meanPct);
}

function computeFeeSummary(school: SchoolData, session: SessionIdentity): string {
  const isParentOrLearner = session.role === 'PARENT' || session.role === 'LEARNER';
  const targetAdm = (session.childAdm || session.learnerAdm || '').trim().toUpperCase();
  const structures = school.fees?.structures || [];
  const payments = school.fees?.payments || [];

  if (isParentOrLearner) {
    if (!targetAdm) {
      return `### Fee Status\n\nNo learner admission number is linked to your account yet. Contact the school office to link your record.`;
    }
    const student = Object.values(school.classes || {})
      .flatMap((c) => Object.values(c.students || {}))
      .find((s) => String(s.adm || '').trim().toUpperCase() === targetAdm);

    const billed = student
      ? structures
          .filter((f) => f.className.trim().toLowerCase() === student.className.trim().toLowerCase())
          .reduce((sum, f) => sum + Number(f.amount || 0), 0)
      : 0;
    const learnerPayments = payments.filter((p) => String(p.adm || '').trim().toUpperCase() === targetAdm);
    const paid = learnerPayments.reduce((sum, p) => sum + Number(p.amount || 0), 0);
    const balance = Math.max(0, billed - paid);

    const lines = [
      `### Fee Summary — ${student?.name || targetAdm} (${targetAdm})`,
      '',
      `- **Total Billed:** ${fmtKes(billed)}`,
      `- **Total Paid:** ${fmtKes(paid)}`,
      `- **Balance Remaining:** ${fmtKes(balance)}`,
    ];

    if (learnerPayments.length) {
      lines.push('', '**Recent Payments**');
      learnerPayments.slice(0, 5).forEach((p) => {
        lines.push(`- ${p.date || '—'} · ${fmtKes(p.amount)} via ${p.method}${p.ref ? ` (Ref: ${p.ref})` : ''}`);
      });
    } else {
      lines.push('', '_No payments have been posted for this admission number yet._');
    }
    return lines.join('\n');
  }

  if (!FINANCE_ROLES.has(session.role)) {
    return `### Fee Privacy Notice\n\nSchool-wide fee billing and balances are restricted to school leadership and the Bursar/Secretary. Ask your **HOE, HOS, Principal, Deputy, or Bursar** for finance reports.`;
  }

  const billedByClass = new Map<string, number>();
  for (const st of structures) {
    const k = st.className.trim().toLowerCase();
    billedByClass.set(k, (billedByClass.get(k) || 0) + Number(st.amount || 0));
  }

  let totalBilled = 0;
  const studentBalances: Array<{ adm: string; name: string; className: string; billed: number; paid: number; balance: number }> = [];
  const paidByAdm = new Map<string, number>();
  const byMethod: Record<string, number> = {};

  for (const p of payments) {
    const admKey = String(p.adm || '').trim().toUpperCase();
    paidByAdm.set(admKey, (paidByAdm.get(admKey) || 0) + Number(p.amount || 0));
    byMethod[p.method] = (byMethod[p.method] || 0) + Number(p.amount || 0);
  }

  for (const [className, cls] of Object.entries(school.classes || {})) {
    const classFee = billedByClass.get(className.trim().toLowerCase()) || 0;
    for (const s of Object.values(cls.students || {})) {
      const admKey = String(s.adm || '').trim().toUpperCase();
      const paid = paidByAdm.get(admKey) || 0;
      totalBilled += classFee;
      if (classFee > 0 || paid > 0) {
        studentBalances.push({
          adm: s.adm,
          name: s.name,
          className,
          billed: classFee,
          paid,
          balance: Math.max(0, classFee - paid),
        });
      }
    }
  }

  const totalCollected = payments.reduce((sum, p) => sum + Number(p.amount || 0), 0);
  const outstanding = Math.max(0, totalBilled - totalCollected);
  const rate = totalBilled > 0 ? Math.round((totalCollected / totalBilled) * 1000) / 10 : 0;

  const lines = [
    `### Fee Collection & Balances — ${school.profile.name}`,
    '',
    `- **Fee Structures Configured:** ${structures.length}`,
    `- **Total Billed:** ${fmtKes(totalBilled)}`,
    `- **Total Collected:** ${fmtKes(totalCollected)}${totalBilled > 0 ? ` (**${rate}%** collection rate)` : ''}`,
    `- **Outstanding Balance:** ${fmtKes(outstanding)}`,
    `- **Transactions Posted:** ${payments.length}`,
  ];

  const methods = Object.entries(byMethod);
  if (methods.length) {
    lines.push('', '**Collections by Method**');
    methods.sort((a, b) => b[1] - a[1]).forEach(([method, amount]) => {
      lines.push(`- **${method}:** ${fmtKes(amount)}`);
    });
  }

  const topArrears = studentBalances
    .filter((b) => b.balance > 0)
    .sort((a, b) => b.balance - a.balance)
    .slice(0, 8);

  if (topArrears.length) {
    lines.push('', '**Highest Outstanding Balances**');
    topArrears.forEach((b, idx) => {
      lines.push(`${idx + 1}. **${b.name}** (${b.adm}, ${b.className}) — Balance: **${fmtKes(b.balance)}** _(Paid ${fmtKes(b.paid)} of ${fmtKes(b.billed)})_`);
    });
  } else if (!structures.length) {
    lines.push('', '_No fee structures have been added yet. Open the **Fees** module to add class fee billing._');
  } else {
    lines.push('', '_All billed learners are currently cleared._');
  }

  if (PAYROLL_ROLES.has(session.role) && (school.payroll || []).length > 0) {
    const totalNet = school.payroll.reduce((sum, p) => sum + Number(p.net || 0), 0);
    lines.push('', `**Payroll Snapshot:** ${school.payroll.length} payslip record(s) totaling **${fmtKes(totalNet)}** net.`);
  }

  return lines.join('\n');
}

function buildPerformanceSummary(
  school: SchoolData,
  session: SessionIdentity,
  examName: string | null,
  focus: 'bands' | 'support' | 'top' | 'subjects' = 'bands',
  specificSubject?: string,
): string {
  const analytics = analyzeAccessibleClasses(school, session, examName);
  if (!analytics.length) {
    return `### Academic Performance\n\nNo classes are currently assigned or registered under your view. Add classes and learners in **Setup** to see live analytics.`;
  }

  const examLabel = examName ? `Latest Exam: **${examName}**` : 'No exam cycles recorded yet';
  const lines: string[] = [
    `### Academic Analysis — ${school.profile.name}`,
    examLabel,
    '',
  ];

  if (focus === 'subjects' || specificSubject) {
    const subjects = computeSubjectBreakdown(analytics);
    const filtered = specificSubject
      ? subjects.filter((s) => s.subject.toLowerCase().includes(specificSubject.toLowerCase()))
      : subjects;

    if (!filtered.length) {
      lines.push(
        specificSubject
          ? `No recorded marks were found yet for **${specificSubject}** in **${examName || 'the latest exam'}**.`
          : `No subject marks have been entered yet for **${examName || 'the latest exam'}**.`,
      );
      return lines.join('\n');
    }

    (['CBC', '844'] as CurriculumSystem[]).forEach((sys) => {
      const group = filtered.filter((s) => s.system === sys);
      if (!group.length) return;
      lines.push(`#### ${systemLabel(sys)} Subjects`);
      group.forEach((s) => {
        const band = s.meanPct >= 75 ? '🟢 Green' : s.meanPct >= 50 ? '🟡 Yellow' : '⚪ Gray';
        lines.push(`- **${s.subject}:** ${fmtPct(s.meanPct)} ${band} (${s.entries} mark(s), ${s.below50} below 50%)`);
      });
      lines.push('');
    });
    return lines.join('\n').trim();
  }

  const hasAnyAssessed = analytics.some((c) => c.assessedCount > 0);
  if (!hasAnyAssessed) {
    lines.push('_Marks have not been recorded yet for the latest exam._', '');
    lines.push('**Registered Classes**');
    analytics.forEach((c) => {
      lines.push(`- **${c.className}** (${systemLabel(c.system)}) — ${c.learnerCount} learner(s), Class Teacher: ${c.teacher}`);
    });
    return lines.join('\n');
  }

  // Strictly keep CBC/CBE and 8-4-4 separate
  (['CBC', '844'] as CurriculumSystem[]).forEach((sys) => {
    const group = analytics.filter((c) => c.system === sys);
    if (!group.length) return;

    const totalLearners = group.reduce((sum, c) => sum + c.learnerCount, 0);
    const totalAssessed = group.reduce((sum, c) => sum + c.assessedCount, 0);
    const totalGreen = group.reduce((sum, c) => sum + c.greenCount, 0);
    const totalYellow = group.reduce((sum, c) => sum + c.yellowCount, 0);
    const totalGray = group.reduce((sum, c) => sum + c.grayCount, 0);
    const allScores = group.flatMap((c) => c.rows.map((r) => r.overall as number));
    const sysMean = meanOf(allScores);

    lines.push(`#### ${systemLabel(sys)} (${group.length} class${group.length === 1 ? '' : 'es'})`);
    lines.push(
      `- **System Mean:** ${fmtPct(sysMean)} · **Assessed:** ${totalAssessed}/${totalLearners} learners`,
    );
    lines.push(
      `- **Bands:** 🟢 Green (75%+): **${totalGreen}** · 🟡 Yellow (50–74%): **${totalYellow}** · ⚪ Gray (<50%): **${totalGray}**`,
    );
    lines.push('');

    group
      .slice()
      .sort((a, b) => (b.meanPct ?? -1) - (a.meanPct ?? -1))
      .forEach((c) => {
        lines.push(
          `- **${c.className}** (${c.teacher !== '—' ? `CT: ${c.teacher}` : 'No CT'}): Mean **${fmtPct(c.meanPct)}** · 🟢 ${c.greenCount} / 🟡 ${c.yellowCount} / ⚪ ${c.grayCount} (${c.assessedCount}/${c.learnerCount} assessed)`,
        );
      });

    const sysRows = group.flatMap((c) => c.rows);

    if (focus === 'top') {
      const top = sysRows.slice().sort((a, b) => (b.overall ?? 0) - (a.overall ?? 0)).slice(0, 8);
      if (top.length) {
        lines.push('', `**Top Performers (${systemLabel(sys)})**`);
        top.forEach((r, i) => {
          lines.push(`${i + 1}. **${r.student.name}** (${r.student.adm}, ${r.className}) — **${fmtPct(r.overall)}** (${r.grade})`);
        });
      }
    } else {
      const support = sysRows
        .filter((r) => (r.overall ?? 0) < 50)
        .sort((a, b) => (a.overall ?? 0) - (b.overall ?? 0))
        .slice(0, 10);

      if (support.length) {
        lines.push('', `**Learners Needing Support (<50% · ${systemLabel(sys)})**`);
        support.forEach((r) => {
          const weakSub = r.subjectMarks
            .filter((m) => typeof m.pct === 'number')
            .sort((a, b) => (a.pct ?? 0) - (b.pct ?? 0))[0];
          const weakNote = weakSub ? ` · Lowest: ${weakSub.sub} (${fmtPct(weakSub.pct)})` : '';
          lines.push(`- **${r.student.name}** (${r.student.adm}, ${r.className}) — **${fmtPct(r.overall)}** (${r.grade})${weakNote}`);
        });
      } else {
        lines.push('', `_Great work — no assessed learners are below 50% in ${systemLabel(sys)}._`);
      }
    }
    lines.push('');
  });

  if (focus === 'bands') {
    const subjects = computeSubjectBreakdown(analytics);
    if (subjects.length) {
      const weakest = subjects.slice().sort((a, b) => a.meanPct - b.meanPct).slice(0, 3);
      const strongest = subjects.slice().sort((a, b) => b.meanPct - a.meanPct).slice(0, 3);
      lines.push('**Key Subject Highlights**');
      lines.push(`- **Strongest:** ${strongest.map((s) => `${s.subject} (${systemLabel(s.system)}: ${fmtPct(s.meanPct)})`).join(', ')}`);
      lines.push(`- **Needs Focus:** ${weakest.map((s) => `${s.subject} (${systemLabel(s.system)}: ${fmtPct(s.meanPct)})`).join(', ')}`);
    }
  }

  return lines.join('\n').trim();
}

function buildStaffSummary(school: SchoolData): string {
  const staff = school.staff || [];
  const approved = staff.filter((s) => s.status === 'APPROVED');
  const pending = staff.filter((s) => s.status === 'PENDING');
  const rejected = staff.filter((s) => s.status === 'REJECTED');

  const lines = [
    `### Staff & Approvals — ${school.profile.name}`,
    '',
    `- **Head of Examination (HOE):** ${school.hoe?.name || '—'} (${school.hoe?.email || '—'})`,
    `- **Approved Staff:** ${approved.length}`,
    `- **Pending Approval:** ${pending.length}`,
  ];
  if (rejected.length) lines.push(`- **Rejected:** ${rejected.length}`);

  if (pending.length) {
    lines.push('', '**Pending Requests**');
    pending.forEach((s) => {
      lines.push(`- **${s.name}** — ${ROLE_LABELS[s.role] || s.role}${s.className ? ` · ${s.className}` : ''}${s.subject ? ` · ${s.subject}` : ''} (${s.email})`);
    });
  }

  if (approved.length) {
    lines.push('', '**Approved Staff Directory**');
    approved.slice(0, 20).forEach((s) => {
      const assignment = [s.className, s.subject].filter(Boolean).join(' / ');
      lines.push(`- **${s.name}** — ${ROLE_LABELS[s.role] || s.role}${assignment ? ` (${assignment})` : ''}`);
    });
    if (approved.length > 20) {
      lines.push(`- _…and ${approved.length - 20} more approved staff account(s)._`);
    }
  } else if (!pending.length) {
    lines.push('', '_No additional staff accounts registered yet._');
  }

  return lines.join('\n');
}

function buildAttendanceSummary(school: SchoolData, session: SessionIdentity): string {
  const all = school.attendance || [];
  const targetAdm = (session.childAdm || session.learnerAdm || '').trim().toUpperCase();
  const records =
    session.role === 'PARENT' || session.role === 'LEARNER'
      ? all.filter((r) => String(r.adm || '').trim().toUpperCase() === targetAdm)
      : all;

  if (!records.length) {
    return `### Attendance Summary\n\nNo attendance records have been posted yet. Open **Attendance** to mark daily registers.`;
  }

  const dates = Array.from(new Set(records.map((r) => r.date))).sort((a, b) => b.localeCompare(a));
  const latestDate = dates[0];
  const latest = records.filter((r) => r.date === latestDate);
  const present = latest.filter((r) => r.status === 'Present').length;
  const absent = latest.filter((r) => r.status === 'Absent');
  const late = latest.filter((r) => r.status === 'Late');

  const overallPresent = records.filter((r) => r.status === 'Present').length;
  const overallRate = Math.round((overallPresent / records.length) * 1000) / 10;

  const lines = [
    `### Attendance Summary — ${school.profile.name}`,
    '',
    `- **Latest Register Date:** ${latestDate} (${latest.length} entry/entries)`,
    `- **Present:** ${present} · **Late:** ${late.length} · **Absent:** ${absent.length}`,
    `- **All-Time Attendance Rate:** **${overallRate}%** across ${records.length} record(s)`,
  ];

  if (absent.length) {
    lines.push('', `**Absent on ${latestDate}**`);
    absent.slice(0, 12).forEach((r) => {
      lines.push(`- **${r.name}** (${r.adm}, ${r.className})`);
    });
  }
  if (late.length) {
    lines.push('', `**Late on ${latestDate}**`);
    late.slice(0, 12).forEach((r) => {
      lines.push(`- **${r.name}** (${r.adm}, ${r.className})`);
    });
  }
  return lines.join('\n');
}

function buildDisciplineAndLibrary(school: SchoolData): string {
  const discipline = school.discipline || [];
  const books = school.books || [];
  const totalCopies = books.reduce((s, b) => s + Number(b.copies || 0), 0);
  const totalAvailable = books.reduce((s, b) => s + Number(b.available || 0), 0);
  const activeLoans = books.flatMap((b) =>
    (b.loans || [])
      .filter((l) => !l.returned)
      .map((l) => ({ title: b.title, ...l })),
  );

  const lines = [
    `### Discipline & Library — ${school.profile.name}`,
    '',
    `#### Discipline (${discipline.length} total record(s))`,
  ];

  if (discipline.length) {
    discipline
      .slice()
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
      .slice(0, 6)
      .forEach((d) => {
        lines.push(`- **${d.name}** (${d.className}) — ${d.offence} · _Action: ${d.action}_ (${d.date})`);
      });
  } else {
    lines.push('- _No discipline incidents recorded._');
  }

  lines.push('', `#### Library (${books.length} title(s), ${totalAvailable}/${totalCopies} copies available)`);
  if (activeLoans.length) {
    lines.push(`- **Unreturned Loans:** ${activeLoans.length}`);
    activeLoans.slice(0, 8).forEach((l) => {
      lines.push(`  - *${l.title}* — **${l.name}** (${l.adm}, ${l.className}) · Borrowed ${l.date}`);
    });
  } else {
    lines.push('- _No unreturned book loans right now._');
  }

  return lines.join('\n');
}

function buildSubscriptionSummary(school: SchoolData): string {
  const sub = getSchoolSubscriptionStatus(school);
  const breakdown = getSchoolLearnerBreakdown(school);
  const monthly = calculateSubscriptionBreakdown(breakdown.total, 30);

  const lines = [
    `### School Subscription — ${school.profile.name}`,
    '',
    `- **Status:** ${sub.status.toUpperCase()} (${sub.daysRemaining} day(s) remaining)`,
    `- **Registered Learners (Auto-Counted):** **${breakdown.total}** unique learner(s)`,
    `- **30-Day Subscription Estimate:** **${fmtKes(monthly.payableKes)}** (${monthly.ratePer30Days} KSh per learner / 30 days)`,
    `- **Expires:** ${new Date(sub.expiresAt).toLocaleDateString('en-KE', { dateStyle: 'medium' })}`,
  ];

  if (breakdown.classes.length) {
    lines.push('', '**Auto-Counted Class Breakdown**');
    breakdown.classes.forEach((c) => {
      lines.push(`- **${c.name}:** ${c.count} learner(s)`);
    });
  }

  return lines.join('\n');
}

function buildOperationsSummary(school: SchoolData): string {
  const exams = school.exams || [];
  const releases = school.gradeReleases || [];
  const homework = school.homework || [];
  const notices = school.announcements || [];
  const calendar = school.calendar || [];
  const onlineExams = school.onlineExams || [];

  const lines = [
    `### Exams, Notices & Operations — ${school.profile.name}`,
    '',
    `- **Exams Created:** ${exams.length} (${exams.filter((e) => e.released).length} released)`,
    `- **Grade Releases Published:** ${releases.length}`,
    `- **Online Exams:** ${onlineExams.length}`,
    `- **Homework Assignments:** ${homework.length}`,
    `- **Schemes of Work Entries:** ${(school.schemesOfWork || []).length}`,
    `- **Timetable Lessons:** ${(school.timetable || []).length}`,
    `- **CBC Competency Records:** ${(school.competencies || []).length}`,
    `- **Inventory Items:** ${(school.inventory || []).length}`,
  ];

  if (notices.length) {
    lines.push('', '**Recent Announcements**');
    notices.slice(0, 4).forEach((n) => {
      lines.push(`- _(${n.audience})_ ${n.message}`);
    });
  }
  if (calendar.length) {
    lines.push('', '**Upcoming Calendar Events**');
    calendar.slice(0, 5).forEach((c) => {
      lines.push(`- **${c.date}** · ${c.title} _(${c.type})_`);
    });
  }
  return lines.join('\n');
}

function findMatchingStudent(school: SchoolData, session: SessionIdentity, prompt: string): string | null {
  const students = getAccessibleStudents(school, session);
  if (!students.length) return null;
  const q = prompt.trim().toLowerCase();

  // Check ADM exact token first
  const byAdm = students.find((s) => {
    const adm = String(s.adm || '').trim().toLowerCase();
    return adm.length >= 2 && new RegExp(`\\b${adm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(q);
  });

  // Or match full name or 2+ word match
  const match =
    byAdm ||
    students.find((s) => {
      const name = String(s.name || '').trim().toLowerCase();
      if (!name || name.length < 4) return false;
      if (q.includes(name)) return true;
      const parts = name.split(/\s+/).filter((p) => p.length >= 4);
      return parts.length >= 2 && parts.filter((p) => q.includes(p)).length >= 2;
    });

  if (!match) return null;

  const examName = latestExamName(school);
  const cls = school.classes?.[match.className];
  const system: CurriculumSystem = cls?.system === '844' ? '844' : 'CBC';
  const marksMap = examName ? match.marks?.[examName] || {} : {};
  const entries = Object.entries(marksMap).filter(([, m]) => m && Number(m.outOf) > 0);
  const pcts = entries.map(([, m]) => Math.round((Number(m.raw) / Number(m.outOf)) * 1000) / 10);
  const avg = meanOf(pcts);

  const lines = [
    `### Learner Profile — ${match.name}`,
    '',
    `- **Admission No:** ${match.adm}`,
    `- **Class:** ${match.className} (${systemLabel(system)})`,
    match.pathway ? `- **Pathway:** ${match.pathway}` : '',
    `- **Latest Exam (${examName || '—'}):** ${avg !== null ? `**${fmtPct(avg)}** across ${entries.length} subject(s)` : 'No marks recorded yet'}`,
  ].filter(Boolean);

  if (entries.length) {
    lines.push('', '**Subject Breakdown**');
    entries.forEach(([sub, m]) => {
      const pct = Math.round((Number(m.raw) / Number(m.outOf)) * 1000) / 10;
      lines.push(`- **${sub}:** ${m.raw}/${m.outOf} (**${pct}%**, ${m.grade})`);
    });
  }

  return lines.join('\n');
}

function buildSchoolOverview(school: SchoolData, session: SessionIdentity): string {
  const breakdown = getSchoolLearnerBreakdown(school);
  const classes = getAccessibleClasses(school, session);
  const cbcClasses = classes.filter((cn) => school.classes[cn]?.system !== '844');
  const sys844Classes = classes.filter((cn) => school.classes[cn]?.system === '844');
  const examName = latestExamName(school);
  const sub = getSchoolSubscriptionStatus(school);

  const lines = [
    `### ${school.profile.name} — Live Account Overview`,
    `School Code: **${school.code}** · Term: **${school.profile.term}** · Viewing as **${ROLE_LABELS[session.role]}**`,
    '',
    `- **Learners (Auto-Counted Unique):** **${breakdown.total}**`,
    `- **Classes:** ${classes.length} total (**${cbcClasses.length} CBC/CBE**, **${sys844Classes.length} 8-4-4**)`,
    `- **Staff:** ${(school.staff || []).filter((s) => s.status === 'APPROVED').length} approved · ${(school.staff || []).filter((s) => s.status === 'PENDING').length} pending`,
    `- **Exams:** ${(school.exams || []).length} created · ${(school.gradeReleases || []).length} grade release(s)`,
    `- **Attendance Records:** ${(school.attendance || []).length}`,
    `- **Library Books:** ${(school.books || []).length} title(s)`,
    `- **Discipline Records:** ${(school.discipline || []).length}`,
    `- **Subscription:** ${sub.status.toUpperCase()} (${sub.daysRemaining} day(s) left)`,
  ];

  if (FINANCE_ROLES.has(session.role)) {
    const collected = (school.fees?.payments || []).reduce((s, p) => s + Number(p.amount || 0), 0);
    lines.push(`- **Fees Collected:** **${fmtKes(collected)}** (${(school.fees?.payments || []).length} payment(s))`);
  }

  lines.push('', buildPerformanceSummary(school, session, examName, 'bands'));

  lines.push(
    '',
    '---',
    '_Tip: Ask me about **top performers**, **learners needing support**, a **specific subject**, **fees**, **staff**, **attendance**, **discipline & library**, or **subscription**._',
  );

  return lines.join('\n');
}

function detectSubjectName(school: SchoolData, prompt: string): string | undefined {
  const lower = prompt.toLowerCase();
  const knownSubjects = new Set<string>([
    'mathematics', 'maths', 'math', 'english', 'kiswahili', 'chemistry', 'physics', 'biology',
    'history', 'geography', 'cre', 'ire', 'business', 'agriculture', 'computer',
    'integrated science', 'social studies', 'pre-technical', 'creative arts', 'home science',
  ]);
  for (const cls of Object.values(school.classes || {})) {
    for (const sub of cls.subjects || []) {
      if (sub.trim().length >= 3) knownSubjects.add(sub.trim().toLowerCase());
    }
  }

  const ordered = Array.from(knownSubjects).sort((a, b) => b.length - a.length);
  for (const s of ordered) {
    if (lower.includes(s)) {
      if (s === 'math' || s === 'maths') return 'math';
      return s;
    }
  }
  return undefined;
}

export function generateLocalKirwaReply({
  prompt,
  school,
  session,
  attachmentName,
}: LocalKirwaReplyInput): string {
  const raw = String(prompt || '').trim();
  const q = raw.toLowerCase();
  const examName = latestExamName(school);
  const firstName = (session.name || 'there').split(/\s+/)[0];

  const attachmentNote = attachmentName
    ? `\n\n> _Attachment received: **${attachmentName}**. I analyzed your live school account data directly in your browser._`
    : '';

  // Warm greeting / casual opener
  if (/^(hey|hi|hello|hola|sasa|mambo|niaje|good\s+(morning|afternoon|evening)|how\s+are\s+you)\b[!.,?\s]*$/i.test(q)) {
    const breakdown = getSchoolLearnerBreakdown(school);
    const classCount = getAccessibleClasses(school, session).length;
    return [
      `Hello **${firstName}**! I'm **Kirwa AI**, connected directly to **${school.profile.name}**'s live school records.`,
      '',
      `Right now I can see **${breakdown.total} learner(s)** across **${classCount} class(es)**${examName ? ` and your latest exam **${examName}**` : ''}.`,
      '',
      'Try asking me:',
      '- *"Analyze our latest class means keeping CBC/CBE and 8-4-4 separate"*',
      '- *"Which learners need support below 50%?"*',
      '- *"Show our top performers"*',
      FINANCE_ROLES.has(session.role)
        ? '- *"Summarize our fee collection and balances"*'
        : '- *"Check today’s attendance"*',
      '- *"Give me a school account summary"*',
    ].join('\n');
  }

  if (/\b(thank you|thanks|asante|shukran|great|awesome|cool|ok|okay)\b/i.test(q) && q.split(/\s+/).length <= 5) {
    return `You're welcome, **${firstName}**! Let me know whenever you want another analysis of **${school.profile.name}**'s classes, learners, fees, staff, or attendance.`;
  }

  if (/\b(help|what can you do|commands|capabilities|guide)\b/i.test(q) && q.length < 60) {
    return [
      `### How I Can Help You, ${firstName}`,
      'I read your live **Firebase school data directly** right here (instant, works offline too):',
      '- **Academic Analytics:** Class means, CBC/CBE vs 8-4-4 separated, Green (75%+), Yellow (50–74%), Gray (<50%) counts.',
      '- **Support & Merit Lists:** Learners scoring below 50% or your top performers.',
      '- **Subject Breakdown:** Type any subject (e.g., *Mathematics*, *Chemistry*, *English*).',
      '- **Learner Lookup:** Mention a learner’s ADM number or full name.',
      '- **Operations:** Attendance, staff & pending approvals, discipline, library loans, exams, releases, calendar, and notices.',
      '- **Finance & Plans:** Fee balances (role-protected) and auto-counted subscription estimates.',
    ].join('\n');
  }

  // Specific learner lookup first if user asks about an ADM or full name
  const studentReply = findMatchingStudent(school, session, raw);
  if (studentReply) {
    return `${studentReply}${attachmentNote}`;
  }

  // Subscription / plan / renewal
  if (/\b(subscription|renew|billing|trial|plan|upgrade|expiry|expire)\b/i.test(q)) {
    return `${buildSubscriptionSummary(school)}${attachmentNote}`;
  }

  // Fees / finance / balances / payroll
  if (/\b(fee|fees|balance|balances|arrears|payment|payments|mpesa|m-pesa|collection|bursar|payroll|salary|invoice|billed|owing)\b/i.test(q)) {
    return `${computeFeeSummary(school, session)}${attachmentNote}`;
  }

  // Staff / teachers / approvals
  if (/\b(staff|teacher|teachers|pending|approval|approvals|hod|principal|deputy|role|roles|account|accounts)\b/i.test(q) && !/\b(class mean|performance|overview|summary)\b/i.test(q)) {
    return `${buildStaffSummary(school)}${attachmentNote}`;
  }

  // Attendance
  if (/\b(attendance|absent|late|present|register|roll\s*call|today)\b/i.test(q)) {
    return `${buildAttendanceSummary(school, session)}${attachmentNote}`;
  }

  // Discipline / library
  if (/\b(discipline|incident|offence|offense|suspension|library|book|books|loan|loans|unreturned|overdue)\b/i.test(q)) {
    return `${buildDisciplineAndLibrary(school)}${attachmentNote}`;
  }

  // Full overview / account summary
  if (/\b(overview|entire school|full summary|school account|account summary|status of|everything|snapshot)\b/i.test(q)) {
    return `${buildSchoolOverview(school, session)}${attachmentNote}`;
  }

  // Top performers / merit / best
  if (/\b(top|best|merit|rank|ranking|champion|highest|leading|star|excelling)\b/i.test(q)) {
    return `${buildPerformanceSummary(school, session, examName, 'top')}${attachmentNote}`;
  }

  // Learners needing support / struggling
  if (/\b(support|struggling|weak|below\s*50|at[\s-]*risk|intervention|remedial|fail|failing|lowest|behind)\b/i.test(q) && !/\b(class mean|green|yellow|gray|bands)\b/i.test(q)) {
    return `${buildPerformanceSummary(school, session, examName, 'support')}${attachmentNote}`;
  }

  // Specific subject or subject comparison
  const mentionedSubject = detectSubjectName(school, raw);
  if (mentionedSubject || /\b(subject|subjects|subject mean|subject breakdown|strand)\b/i.test(q)) {
    return `${buildPerformanceSummary(school, session, examName, 'subjects', mentionedSubject)}${attachmentNote}`;
  }

  // Class means / performance / bands
  if (/\b(mean|means|class|classes|performance|band|bands|green|yellow|gray|grey|cbc|cbe|8-4-4|844|grade|grades|result|results|marks|score|scores|analyz|analys)\b/i.test(q)) {
    return `${buildPerformanceSummary(school, session, examName, 'bands')}${attachmentNote}`;
  }

  // Exams / releases / homework / notices / timetable / calendar
  if (/\b(exam|exams|release|releases|homework|scheme|timetable|calendar|event|events|announcement|announcements|notice|notices|inventory|competenc|online exam)\b/i.test(q)) {
    return `${buildOperationsSummary(school)}${attachmentNote}`;
  }

  // Smart fallback: always give real live school snapshot (never a dead error)
  if (!ADMIN_STAFF_ROLES.has(session.role)) {
    return `${buildPerformanceSummary(school, session, examName, 'bands')}\n\n${buildOperationsSummary(school)}${attachmentNote}`;
  }

  return `${buildSchoolOverview(school, session)}${attachmentNote}`;
}

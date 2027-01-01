import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BadgeCheck,
  BookOpen,
  Camera,
  Check,
  CheckCheck,
  Copy,
  FileText,
  Lock,
  MessageSquarePlus,
  MoreVertical,
  Paperclip,
  RefreshCw,
  Send,
  ShieldCheck,
  Smile,
  Square,
  Trash2,
  TrendingUp,
  Users,
  Volume2,
  VolumeX,
  Wallet,
  X,
} from 'lucide-react';
import { computeCohortRows, getClassTeacherName, systemLabel } from '../../lib/grading';
import { generateLocalKirwaReply } from '../../lib/localKirwaAI';
import { getAccessibleClasses, getAccessibleStudents } from '../../lib/storage';
import { ROLE_LABELS, SchoolData, SessionIdentity } from '../../types/kirwa';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: number;
  attachmentName?: string;
  error?: string;
}

interface ChatThread {
  id: string;
  title: string;
  messages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
}

interface KirwaAIChatModuleProps {
  school: SchoolData;
  session: SessionIdentity;
}

interface QuickPrompt {
  label: string;
  prompt: string;
  icon: React.ComponentType<{ className?: string }>;
}

const MAX_THREADS = 30;
const MAX_STORED_MESSAGES = 50;
const MAX_CONTEXT_CHARS = 35500;
const QUICK_EMOJIS = ['👋', '👍', '🙏', '✅', '📊', '📚', '🎓', '🏫', '⭐', '🔥', '👏', '❤️', '😊', '📅', '💰', '📝'];

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function threadsStorageKey(schoolCode: string): string {
  return `kirwa_ai_threads_v1_${String(schoolCode || 'SCHOOL').toUpperCase()}`;
}

function loadThreads(schoolCode: string): ChatThread[] {
  try {
    const raw = localStorage.getItem(threadsStorageKey(schoolCode));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (t): t is ChatThread =>
          Boolean(t) &&
          typeof t === 'object' &&
          typeof (t as ChatThread).id === 'string' &&
          typeof (t as ChatThread).title === 'string' &&
          Array.isArray((t as ChatThread).messages),
      )
      .slice(0, MAX_THREADS);
  } catch {
    return [];
  }
}

function saveThreads(schoolCode: string, threads: ChatThread[]): void {
  try {
    const trimmed = threads.slice(0, MAX_THREADS).map((t) => ({
      ...t,
      messages: t.messages.slice(-MAX_STORED_MESSAGES),
    }));
    localStorage.setItem(threadsStorageKey(schoolCode), JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors
  }
}

function buildThreadTitle(text: string): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'New chat';
  return cleaned.length > 42 ? `${cleaned.slice(0, 40).trim()}…` : cleaned;
}

function formatClock(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatDateLabel(timestamp: number): string {
  const d = new Date(timestamp);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString('en-KE', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function formatRelativeDate(timestamp: number): string {
  const diffMs = Date.now() - timestamp;
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days}d ago`;
  return new Date(timestamp).toLocaleDateString('en-KE', { day: 'numeric', month: 'short' });
}

function KirwaAIRing({ size = 38 }: { size?: number }) {
  const petals = [
    { angle: 0, color: '#6366F1' },
    { angle: 45, color: '#8B5CF6' },
    { angle: 90, color: '#A855F7' },
    { angle: 135, color: '#7C3AED' },
    { angle: 180, color: '#3B82F6' },
    { angle: 225, color: '#06B6D4' },
    { angle: 270, color: '#14B8A6' },
    { angle: 315, color: '#4F46E5' },
  ];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      {petals.map((p) => (
        <ellipse
          key={p.angle}
          cx="20"
          cy="7.5"
          rx="3.2"
          ry="5.2"
          fill={p.color}
          opacity="0.92"
          transform={`rotate(${p.angle} 20 20)`}
        />
      ))}
    </svg>
  );
}

/**
 * Comprehensive live snapshot of the user's accessible school account so Kirwa AI
 * can accurately answer questions about profile, staff, classes, learners, marks,
 * exams, releases, fees, attendance, payroll, discipline, library, homework,
 * schemes, competencies, timetable, inventory, announcements, calendar, and logs.
 */
function buildSchoolContext(school: SchoolData, session: SessionIdentity): string {
  const classes = getAccessibleClasses(school, session);
  const students = getAccessibleStudents(school, session);
  const classSet = new Set(classes);
  const canSeeFinance = ['HOE', 'HOS', 'PRINCIPAL', 'DEPUTY', 'BURSAR'].includes(session.role);
  const canSeeStaffAndLogs = ['HOE', 'HOS', 'PRINCIPAL', 'DEPUTY', 'HOD', 'SECRETARY'].includes(
    session.role,
  );
  const sections: string[] = [];

  // 1. Account & School Profile
  const cbcClasses = classes.filter((cn) => school.classes[cn]?.system === 'CBC');
  const sys844Classes = classes.filter((cn) => school.classes[cn]?.system === '844');
  const cbcLearnerCount = cbcClasses.reduce(
    (s, cn) => s + Object.keys(school.classes[cn]?.students || {}).length,
    0,
  );
  const sys844LearnerCount = sys844Classes.reduce(
    (s, cn) => s + Object.keys(school.classes[cn]?.students || {}).length,
    0,
  );

  const profileLines = [
    '=== SCHOOL ACCOUNT PROFILE ===',
    `Name: ${school.profile.name} | Code: ${school.code}`,
    `County: ${school.profile.county || school.county || 'Not set'} | Motto: ${school.profile.motto || 'Not set'}`,
    `Current Term: ${school.profile.term || 'Term 1'} | Account Locked: ${school.locked ? 'Yes' : 'No'}`,
    `Contact: Email ${school.profile.email || 'Not set'} | Phone ${school.profile.phone || 'Not set'}`,
    `Head of Examination (HOE): ${school.hoe.name || 'Not set'} (${school.hoe.email || 'N/A'}${school.hoe.phone ? `, ${school.hoe.phone}` : ''})`,
    `Created: ${school.createdAt ? school.createdAt.slice(0, 10) : 'N/A'}`,
    `Active User: ${session.name} | Role: ${ROLE_LABELS[session.role]}${session.staffClass ? ` | Assigned Class: ${session.staffClass}` : ''}${session.staffSubject ? ` | Subject: ${session.staffSubject}` : ''}${session.learnerAdm ? ` | ADM: ${session.learnerAdm}` : ''}${session.childAdm ? ` | Child ADM: ${session.childAdm}` : ''}`,
    `Totals (accessible): ${classes.length} classes (CBC/CBE: ${cbcClasses.length}, 8-4-4: ${sys844Classes.length}) | ${students.length} learners (CBC/CBE: ${cbcLearnerCount}, 8-4-4: ${sys844LearnerCount})`,
  ];
  if (school.gradingScale) {
    profileLines.push(
      `Custom Grading Scale Thresholds: EE>=${school.gradingScale.EE}%, ME>=${school.gradingScale.ME}%, AE>=${school.gradingScale.AE}%, BE>=${school.gradingScale.BE}%`,
    );
  }
  sections.push(profileLines.join('\n'));

  // 2. Staff Roster
  const approvedStaff = (school.staff || []).filter((s) => s.status === 'APPROVED');
  const pendingStaff = (school.staff || []).filter((s) => s.status === 'PENDING');
  if (canSeeStaffAndLogs) {
    const sLines = [
      `=== STAFF ACCOUNTS (${approvedStaff.length + 1} approved incl. HOE, ${pendingStaff.length} pending) ===`,
    ];
    (school.staff || []).slice(0, 45).forEach((st) => {
      sLines.push(
        `- ${st.name} | ${ROLE_LABELS[st.role] || st.role} | Status: ${st.status}${st.className ? ` | Class: ${st.className}` : ''}${st.subject ? ` | Sub: ${st.subject}` : ''}${st.email ? ` | ${st.email}` : ''}${st.phone ? ` | ${st.phone}` : ''}`,
      );
    });
    if (school.parents?.length) {
      sLines.push(`Linked Parent Accounts: ${school.parents.length}`);
    }
    sections.push(sLines.join('\n'));
  }

  // 3. Assessments & Official Releases
  const exams = school.exams || [];
  const latestExam = exams.length > 0 ? exams[exams.length - 1] : null;
  const eLines = [`=== ASSESSMENTS (${exams.length}) & OFFICIAL RELEASES (${school.gradeReleases?.length || 0}) ===`];
  if (exams.length === 0) {
    eLines.push('No assessments created yet.');
  } else {
    exams.forEach((e) => {
      eLines.push(
        `- ${e.name} | Term: ${e.term} | Type: ${e.type} | Date: ${e.date || 'N/A'} | Released: ${e.released ? 'Yes' : 'No'}`,
      );
    });
  }
  if (school.gradeReleases?.length) {
    eLines.push('Official Grade Releases:');
    school.gradeReleases.slice(-20).forEach((r) => {
      eLines.push(
        `- ${r.grade} (${systemLabel(r.system)}) | ${r.mode === 'combined' ? `${r.term} Combined` : r.exam} | Streams: ${r.classNames.join(', ')} | Learners: ${r.learnerCount} | By: ${r.releasedByName || 'HOE'}`,
      );
    });
  }
  sections.push(eLines.join('\n'));

  // 4. Class Performance & Subject Means (CBC & 8-4-4 kept strictly separate)
  const latestSummaryByAdm = new Map<string, { overall: number | null; grade: string; exam: string }>();
  if (classes.length > 0) {
    const cLines = ['=== CLASSES, STREAMS & ACADEMIC PERFORMANCE ==='];
    const examArg = latestExam ? [latestExam.name] : [];

    classes.forEach((cn) => {
      const cls = school.classes[cn];
      if (!cls) return;
      const ctName = getClassTeacherName(school, cn);
      const stuCount = Object.keys(cls.students || {}).length;
      cLines.push(
        `Class: ${cn} | System: ${systemLabel(cls.system)}${cls.pathway ? ` | Pathway: ${cls.pathway}` : ''} | Class Teacher: ${ctName || 'Unassigned'} | Learners: ${stuCount} | Subjects (${cls.subjects.length}): ${cls.subjects.join(', ')}`,
      );

      if (examArg.length > 0 && stuCount > 0) {
        const { rows, subjects } = computeCohortRows(school, [cn], examArg);
        rows.forEach((r) => {
          latestSummaryByAdm.set(r.student.adm, {
            overall: r.overall,
            grade: r.grade,
            exam: latestExam!.name,
          });
        });
        const scored = rows.filter((r) => r.overall !== null);
        if (scored.length > 0) {
          const mean = (
            scored.reduce((acc, r) => acc + (r.overall ?? 0), 0) / scored.length
          ).toFixed(1);
          const green = scored.filter((r) => (r.overall ?? 0) >= 75).length;
          const yellow = scored.filter((r) => (r.overall ?? 0) >= 50 && (r.overall ?? 0) < 75).length;
          const gray = scored.filter((r) => (r.overall ?? 0) < 50).length;
          const subMeans = subjects
            .map((sub) => {
              const vals = scored
                .map((r) => r.subjectMarks.find((m) => m.sub === sub)?.pct)
                .filter((v): v is number => typeof v === 'number');
              if (vals.length === 0) return null;
              return `${sub} ${(vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(1)}%`;
            })
            .filter(Boolean);
          const top3 = scored
            .slice(0, 3)
            .map((r) => `${r.student.name} (${r.student.adm}: ${r.overall}%, ${r.grade})`)
            .join('; ');
          const needsHelp = scored
            .filter((r) => (r.overall ?? 0) < 50)
            .slice(0, 5)
            .map((r) => `${r.student.name} (${r.student.adm}: ${r.overall}%)`)
            .join('; ');

          cLines.push(
            `  Latest (${latestExam!.name}): ${scored.length}/${stuCount} scored | Mean ${mean}% | Green(75%+)=${green}, Yellow(50-74%)=${yellow}, Gray(<50%)=${gray}`,
          );
          if (subMeans.length > 0) cLines.push(`  Subject means: ${subMeans.join(', ')}`);
          if (top3) cLines.push(`  Top 3: ${top3}`);
          if (needsHelp) cLines.push(`  Support (<50%): ${needsHelp}`);
        } else {
          cLines.push(`  Latest (${latestExam!.name}): No marks entered yet.`);
        }
      }
    });
    sections.push(cLines.join('\n'));
  }

  // 5. Fees & Finance (leadership/bursar) + per-student fee map
  const feePaidByAdm = new Map<string, number>();
  (school.fees?.payments || []).forEach((p) => {
    feePaidByAdm.set(p.adm, (feePaidByAdm.get(p.adm) || 0) + Number(p.amount || 0));
  });
  const feeDueByClass = new Map<string, number>();
  (school.fees?.structures || []).forEach((f) => {
    feeDueByClass.set(f.className, (feeDueByClass.get(f.className) || 0) + Number(f.amount || 0));
  });

  if (canSeeFinance) {
    const payments = school.fees?.payments || [];
    const collected = payments.reduce((sum, p) => sum + Number(p.amount || 0), 0);
    const totalBilled = classes.reduce((acc, cn) => {
      const stuCount = Object.keys(school.classes[cn]?.students || {}).length;
      return acc + stuCount * (feeDueByClass.get(cn) || 0);
    }, 0);
    const balance = Math.max(0, totalBilled - collected);
    const rate = totalBilled > 0 ? ((collected / totalBilled) * 100).toFixed(1) : 'N/A';

    const byMethod = payments.reduce<Record<string, number>>((acc, p) => {
      acc[p.method] = (acc[p.method] || 0) + Number(p.amount || 0);
      return acc;
    }, {});

    const fLines = [
      '=== FEES & FINANCE ===',
      `Total Billed: KSh ${totalBilled.toLocaleString('en-KE')} | Collected: KSh ${collected.toLocaleString('en-KE')} | Balance: KSh ${balance.toLocaleString('en-KE')} | Collection Rate: ${rate}%`,
      `Payment Methods: ${Object.entries(byMethod).map(([m, v]) => `${m} KSh ${v.toLocaleString('en-KE')}`).join(', ') || 'None'}`,
    ];
    if (school.fees?.structures?.length) {
      fLines.push(
        `Fee Structures: ${school.fees.structures.map((s) => `${s.className} (${s.term}): KSh ${Number(s.amount).toLocaleString('en-KE')}`).join('; ')}`,
      );
    }
    if (payments.length > 0) {
      fLines.push('Recent Payments:');
      payments.slice(-15).reverse().forEach((p) => {
        fLines.push(`- ${p.date} | ${p.name} (${p.adm}, ${p.className}) | KSh ${Number(p.amount).toLocaleString('en-KE')} via ${p.method} Ref: ${p.ref}`);
      });
    }
    const defaulters = students
      .map((st) => {
        const billed = feeDueByClass.get(st.className) || 0;
        const paid = feePaidByAdm.get(st.adm) || 0;
        return { st, bal: billed - paid };
      })
      .filter((x) => x.bal > 0)
      .sort((a, b) => b.bal - a.bal)
      .slice(0, 15);
    if (defaulters.length > 0) {
      fLines.push('Top Fee Balances:');
      defaulters.forEach((d) => {
        fLines.push(`- ${d.st.name} (${d.st.adm}, ${d.st.className}): KSh ${d.bal.toLocaleString('en-KE')} owed`);
      });
    }
    sections.push(fLines.join('\n'));
  }

  // 6. Attendance
  const attRecords = (school.attendance || []).filter((a) => classSet.has(a.className));
  if (attRecords.length > 0) {
    const todayIso = new Date().toISOString().slice(0, 10);
    const todayAtt = attRecords.filter((a) => a.date === todayIso);
    const totalPresent = attRecords.filter((a) => a.status === 'Present').length;
    const totalAbsent = attRecords.filter((a) => a.status === 'Absent').length;
    const totalLate = attRecords.filter((a) => a.status === 'Late').length;
    const aLines = [
      `=== ATTENDANCE (${attRecords.length} total logs) ===`,
      `Overall: ${totalPresent} Present, ${totalAbsent} Absent, ${totalLate} Late`,
    ];
    if (todayAtt.length > 0) {
      aLines.push(
        `Today (${todayIso}): ${todayAtt.filter((a) => a.status === 'Present').length} Present, ${todayAtt.filter((a) => a.status === 'Absent').length} Absent, ${todayAtt.filter((a) => a.status === 'Late').length} Late`,
      );
      const absToday = todayAtt.filter((a) => a.status !== 'Present').slice(0, 12);
      if (absToday.length > 0) {
        aLines.push(`Not present today: ${absToday.map((a) => `${a.name} (${a.className}, ${a.status})`).join('; ')}`);
      }
    }
    sections.push(aLines.join('\n'));
  }

  // 7. Payroll (leadership/bursar)
  if (canSeeFinance && school.payroll?.length) {
    const gross = school.payroll.reduce((s, r) => s + Number(r.gross || 0), 0);
    const ded = school.payroll.reduce((s, r) => s + Number(r.deductions || 0), 0);
    const net = school.payroll.reduce((s, r) => s + Number(r.net || 0), 0);
    const pLines = [
      `=== PAYROLL (${school.payroll.length} entries) ===`,
      `Totals: Gross KSh ${gross.toLocaleString('en-KE')} | Deductions KSh ${ded.toLocaleString('en-KE')} | Net KSh ${net.toLocaleString('en-KE')}`,
    ];
    school.payroll.slice(-10).reverse().forEach((r) => {
      pLines.push(`- ${r.month} | ${r.staffName}: Gross ${r.gross}, Ded ${r.deductions}, Net ${r.net}`);
    });
    sections.push(pLines.join('\n'));
  }

  // 8. Discipline & Library
  const opsLines: string[] = [];
  const disc = (school.discipline || []).filter((d) => classSet.has(d.className));
  if (disc.length > 0) {
    opsLines.push(`=== DISCIPLINE (${disc.length} incidents) ===`);
    disc.slice(-12).reverse().forEach((d) => {
      opsLines.push(`- ${d.date} | ${d.name} (${d.adm}, ${d.className}): ${d.offence} -> ${d.action}`);
    });
  }
  if (school.books?.length) {
    const totalCopies = school.books.reduce((s, b) => s + b.copies, 0);
    const availableCopies = school.books.reduce((s, b) => s + b.available, 0);
    const activeLoans = school.books.flatMap((b) =>
      b.loans.filter((l) => !l.returned).map((l) => `${l.name} (${l.className}) — "${b.title}" (${l.date})`),
    );
    opsLines.push(`=== LIBRARY (${school.books.length} titles, ${availableCopies}/${totalCopies} available) ===`);
    if (activeLoans.length > 0) {
      opsLines.push(`Active unreturned loans (${activeLoans.length}): ${activeLoans.slice(0, 12).join('; ')}`);
    }
  }
  if (opsLines.length > 0) sections.push(opsLines.join('\n'));

  // 9. Learning & Admin (Online Exams, Homework, Schemes, Competencies, Timetable, Inventory, Calendar, Announcements, Promotions, Transfers, Audit)
  const adminLines: string[] = ['=== LEARNING & OPERATIONS ==='];
  if (school.onlineExams?.length) {
    adminLines.push(`Online Exams (${school.onlineExams.length}): ${school.onlineExams.slice(-8).map((e) => `${e.title} (${e.className}, ${e.questions.length} Qs, ${e.attempts.length} attempts)`).join('; ')}`);
  }
  if (school.homework?.length) {
    adminLines.push(`PDF Homework (${school.homework.length}): ${school.homework.slice(-8).map((h) => `${h.title} (${h.className}, due ${h.due}, ${h.submissions.length} subs)`).join('; ')}`);
  }
  if (school.schemesOfWork?.length) {
    adminLines.push(`Schemes of Work: ${school.schemesOfWork.length} entries`);
  }
  if (school.competencies?.length) {
    adminLines.push(`Competency Records: ${school.competencies.length} entries`);
  }
  if (school.timetable?.length) {
    adminLines.push(`Timetable Slots: ${school.timetable.length} lessons scheduled`);
  }
  if (school.inventory?.length) {
    adminLines.push(`Inventory (${school.inventory.length} items): ${school.inventory.slice(0, 12).map((i) => `${i.name} (${i.qty} @ ${i.location})`).join('; ')}`);
  }
  if (school.announcements?.length) {
    adminLines.push(`Recent Announcements: ${school.announcements.slice(-5).reverse().map((a) => `[${a.audience}] ${a.message.slice(0, 90)}`).join(' | ')}`);
  }
  if (school.calendar?.length) {
    adminLines.push(`Calendar Events: ${school.calendar.slice(0, 10).map((e) => `${e.date}: ${e.title} (${e.type})`).join('; ')}`);
  }
  if (school.promotions?.length) {
    adminLines.push(`Promotions: ${school.promotions.slice(-5).map((p) => `${p.count} learners ${p.from}->${p.to}`).join('; ')}`);
  }
  if (school.transfers?.length) {
    adminLines.push(`Transfers (${school.transfers.length}): ${school.transfers.slice(-6).map((t) => `${t.name} ${t.from}->${t.destination} (${t.status})`).join('; ')}`);
  }
  if (canSeeStaffAndLogs && school.auditLogs?.length) {
    adminLines.push(`Recent Audit Logs: ${school.auditLogs.slice(-8).reverse().map((l) => `${l.at.slice(0, 10)} ${l.user}: ${l.action}`).join('; ')}`);
  }
  if (adminLines.length > 1) sections.push(adminLines.join('\n'));

  // 10. Individual Learner Directory (fills remaining budget up to MAX_CONTEXT_CHARS)
  const baseText = sections.join('\n\n');
  const remainingBudget = MAX_CONTEXT_CHARS - baseText.length - 120;
  if (remainingBudget > 300 && students.length > 0) {
    const dirLines: string[] = [`=== LEARNER DIRECTORY (${students.length} total) ===`];
    let used = dirLines[0].length + 1;
    let listed = 0;
    for (const st of students) {
      const perf = latestSummaryByAdm.get(st.adm);
      const billed = feeDueByClass.get(st.className) || 0;
      const paid = feePaidByAdm.get(st.adm) || 0;
      const balStr = canSeeFinance && billed > 0 ? ` | Bal:${billed - paid}` : '';
      const perfStr = perf && perf.overall !== null ? ` | ${perf.overall}% (${perf.grade})` : '';
      const phoneStr = st.parentPhone && canSeeStaffAndLogs ? ` | P:${st.parentPhone}` : '';
      const line = `${st.adm} | ${st.name} | ${st.className}${st.pathway ? ` [${st.pathway}]` : ''}${perfStr}${balStr}${phoneStr}`;
      if (used + line.length + 1 > remainingBudget) break;
      dirLines.push(line);
      used += line.length + 1;
      listed += 1;
    }
    if (listed < students.length) {
      dirLines.push(`...(${students.length - listed} more learners omitted to fit context window)`);
    }
    sections.push(dirLines.join('\n'));
  }

  return sections.join('\n\n').slice(0, MAX_CONTEXT_CHARS);
}

function renderInline(text: string): React.ReactNode[] {
  const tokens: React.ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) tokens.push(text.slice(lastIndex, match.index));
    const raw = match[0];
    if (raw.startsWith('**') && raw.endsWith('**')) {
      tokens.push(
        <strong key={keyIdx++} className="font-semibold text-[#111B21]">
          {raw.slice(2, -2)}
        </strong>,
      );
    } else if (raw.startsWith('`') && raw.endsWith('`')) {
      tokens.push(
        <code
          key={keyIdx++}
          className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[12px] text-[#1E3A8A]"
        >
          {raw.slice(1, -1)}
        </code>,
      );
    } else if (raw.startsWith('*') && raw.endsWith('*')) {
      tokens.push(
        <em key={keyIdx++} className="italic">
          {raw.slice(1, -1)}
        </em>,
      );
    }
    lastIndex = pattern.lastIndex;
  }
  if (lastIndex < text.length) tokens.push(text.slice(lastIndex));
  return tokens;
}

function isTableSeparator(line: string): boolean {
  return /^\|?[\s:-]+\|[\s|:-]+\|?$/.test(line.trim());
}

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());
}

function MarkdownMessage({ content }: { content: string }) {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;
  let blockKey = 0;

  while (i < lines.length) {
    const trimmed = lines[i].trim();
    if (!trimmed) {
      i += 1;
      continue;
    }

    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      i += 1;
      blocks.push(
        <div key={blockKey++} className="my-2 overflow-hidden rounded-lg border border-slate-200 bg-[#111827]">
          {lang && (
            <div className="border-b border-white/10 px-2.5 py-1 text-[10px] font-medium uppercase tracking-wider text-slate-400">
              {lang}
            </div>
          )}
          <pre className="overflow-x-auto p-2.5 font-mono text-[11.5px] leading-relaxed text-slate-100">
            <code>{codeLines.join('\n')}</code>
          </pre>
        </div>,
      );
      continue;
    }

    if (trimmed.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const header = splitTableRow(lines[i]);
      i += 2;
      const bodyRows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes('|') && lines[i].trim() !== '') {
        bodyRows.push(splitTableRow(lines[i]));
        i += 1;
      }
      blocks.push(
        <div key={blockKey++} className="my-2 overflow-x-auto rounded-lg border border-slate-200">
          <table className="min-w-full border-collapse text-left text-[12px]">
            <thead className="bg-slate-50">
              <tr>
                {header.map((cell, ci) => (
                  <th
                    key={ci}
                    className="border-b border-slate-200 px-2.5 py-1.5 font-semibold text-[#111B21] whitespace-nowrap"
                  >
                    {renderInline(cell)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {bodyRows.map((row, ri) => (
                <tr key={ri}>
                  {header.map((_, ci) => (
                    <td key={ci} className="px-2.5 py-1.5 text-slate-700 align-top">
                      {renderInline(row[ci] ?? '')}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    if (/^[-*_]{3,}$/.test(trimmed)) {
      blocks.push(<hr key={blockKey++} className="my-2 border-slate-200" />);
      i += 1;
      continue;
    }

    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      blocks.push(
        <p key={blockKey++} className="mt-2 mb-1 font-display text-[14px] font-semibold text-[#111B21]">
          {renderInline(headingMatch[2])}
        </p>,
      );
      i += 1;
      continue;
    }

    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*•]\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ul key={blockKey++} className="my-1 ml-4 list-disc space-y-0.5 text-[13.5px] leading-relaxed text-[#111B21] marker:text-[#00A884]">
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item)}</li>
          ))}
        </ul>,
      );
      continue;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ol key={blockKey++} className="my-1 ml-4 list-decimal space-y-0.5 text-[13.5px] leading-relaxed text-[#111B21] marker:font-medium marker:text-[#00A884]">
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item)}</li>
          ))}
        </ol>,
      );
      continue;
    }

    const paraLines: string[] = [trimmed];
    i += 1;
    while (i < lines.length) {
      const nextTrim = lines[i].trim();
      if (
        !nextTrim ||
        nextTrim.startsWith('```') ||
        nextTrim.startsWith('#') ||
        /^[-*•]\s+/.test(nextTrim) ||
        /^\d+\.\s+/.test(nextTrim) ||
        /^[-*_]{3,}$/.test(nextTrim) ||
        (nextTrim.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
      ) {
        break;
      }
      paraLines.push(nextTrim);
      i += 1;
    }
    blocks.push(
      <p key={blockKey++} className="my-1 text-[13.5px] leading-[1.52] text-[#111B21]">
        {paraLines.map((pl, idx) => (
          <React.Fragment key={idx}>
            {idx > 0 && <br />}
            {renderInline(pl)}
          </React.Fragment>
        ))}
      </p>,
    );
  }

  return <div className="space-y-0.5">{blocks}</div>;
}

export function KirwaAIChatModule({ school, session }: KirwaAIChatModuleProps) {
  const [threads, setThreads] = useState<ChatThread[]>(() => loadThreads(school.code));
  const [activeThreadId, setActiveThreadId] = useState<string | null>(() => {
    const initial = loadThreads(school.code);
    return initial[0]?.id ?? null;
  });
  const [draft, setDraft] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [snapshotsOpen, setSnapshotsOpen] = useState(false);
  const [attachedFile, setAttachedFile] = useState<{ name: string; content: string } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [lastEngineUsed, setLastEngineUsed] = useState<{ engine: 'gemini' | 'local'; model: string } | null>(null);
  const [serverAvailable, setServerAvailable] = useState<boolean | null>(null);
  const [aiStatus, setAiStatus] = useState<{
    geminiConfigured: boolean;
    defaultEngine: 'gemini';
    geminiModel: string;
  } | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/kirwa-ai/status')
      .then(async (res) => {
        const contentType = res.headers.get('content-type') || '';
        if (!res.ok || !contentType.includes('application/json')) return null;
        return res.json();
      })
      .then((data) => {
        if (!active) return;
        if (data && typeof data.geminiConfigured === 'boolean') {
          setAiStatus(data);
          setServerAvailable(true);
        } else {
          setServerAvailable(false);
        }
      })
      .catch(() => {
        if (active) setServerAvailable(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    abortRef.current?.abort();
    setStreaming(false);
    const loaded = loadThreads(school.code);
    setThreads(loaded);
    setActiveThreadId(loaded[0]?.id ?? null);
  }, [school.code]);

  useEffect(() => {
    saveThreads(school.code, threads);
  }, [school.code, threads]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const activeThread = useMemo(
    () => threads.find((t) => t.id === activeThreadId) ?? null,
    [threads, activeThreadId],
  );
  const messages = useMemo(() => activeThread?.messages ?? [], [activeThread]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: streaming ? 'auto' : 'smooth' });
  }, [messages.length, messages[messages.length - 1]?.text, streaming]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 112)}px`;
  }, [draft]);

  const schoolContext = useMemo(() => buildSchoolContext(school, session), [school, session]);
  const accessibleClasses = useMemo(() => getAccessibleClasses(school, session), [school, session]);
  const accessibleStudents = useMemo(() => getAccessibleStudents(school, session), [school, session]);
  const canSeeFees = ['HOE', 'HOS', 'PRINCIPAL', 'DEPUTY', 'BURSAR'].includes(session.role);

  const quickPrompts: QuickPrompt[] = useMemo(
    () => [
      {
        label: 'School account summary',
        prompt:
          'Give me a clean overview of our entire school account right now: classes (CBC/CBE vs 8-4-4 separately), learner counts, staff, exams, fees, attendance, and library status.',
        icon: ShieldCheck,
      },
      {
        label: 'Class performance & bands',
        prompt:
          'Analyze our latest class means keeping CBC/CBE and 8-4-4 separate. Show Green (75%+), Yellow (50-74%), and Gray (<50%) counts plus learners who need support.',
        icon: TrendingUp,
      },
      canSeeFees
        ? {
            label: 'Fee collection & balances',
            prompt:
              'Summarize our fee billing, collections, payment methods, and top outstanding learner balances from the live account.',
            icon: Wallet,
          }
        : {
            label: 'Today’s attendance check',
            prompt: 'Summarize attendance records and highlight absent or late learners today.',
            icon: Users,
          },
      {
        label: 'Staff & assignments',
        prompt: 'List our approved and pending staff accounts with their roles, classes, and subjects.',
        icon: Users,
      },
      {
        label: 'Discipline & library loans',
        prompt: 'Summarize recent discipline incidents and any unreturned library books.',
        icon: BookOpen,
      },
      {
        label: 'Draft parent SMS notice',
        prompt:
          'Draft a warm, short WhatsApp/SMS notice informing parents that report forms and updates are ready.',
        icon: FileText,
      },
    ],
    [canSeeFees],
  );

  const stopStreaming = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStreaming(false);
  }, []);

  const handleNewChat = useCallback(() => {
    stopStreaming();
    setActiveThreadId(null);
    setDraft('');
    setAttachedFile(null);
    setHistoryOpen(false);
    setMenuOpen(false);
    setTimeout(() => textareaRef.current?.focus(), 60);
  }, [stopStreaming]);

  const handleClearCurrentChat = useCallback(() => {
    if (!activeThreadId) return;
    stopStreaming();
    setThreads((prev) => prev.filter((t) => t.id !== activeThreadId));
    setActiveThreadId(null);
    setMenuOpen(false);
  }, [activeThreadId, stopStreaming]);

  const handleDeleteThread = useCallback(
    (id: string, e: React.MouseEvent) => {
      e.stopPropagation();
      if (id === activeThreadId) stopStreaming();
      setThreads((prev) => {
        const remaining = prev.filter((t) => t.id !== id);
        if (activeThreadId === id) setActiveThreadId(remaining[0]?.id ?? null);
        return remaining;
      });
    },
    [activeThreadId, stopStreaming],
  );

  const runStream = useCallback(
    async (
      threadId: string,
      historyForApi: Array<{ role: 'user' | 'assistant'; text: string }>,
      assistantMsgId: string,
    ) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setStreaming(true);

      const lastUserText = (historyForApi[historyForApi.length - 1]?.text || '').trim();
      const isCasualGreeting =
        lastUserText.length <= 28 &&
        /^(hey|hi|hello|hola|sasa|mambo|habari|niaje|good\s*(morning|afternoon|evening)|thanks?|thank\s*you|asante|ok|okay|yo|how\s*are\s*you)[!?. ]*$/i.test(
          lastUserText,
        );
      const contextToSend = isCasualGreeting
        ? `School: ${school.profile.name} (${school.code}) | Term: ${school.profile.term} | User: ${session.name} (${ROLE_LABELS[session.role]}) | Accessible Classes: ${accessibleClasses.length} | Learners: ${accessibleStudents.length}`
        : schoolContext;

      const updateAssistant = (updater: (msg: ChatMessage) => ChatMessage) => {
        setThreads((prev) =>
          prev.map((t) =>
            t.id === threadId
              ? {
                  ...t,
                  updatedAt: Date.now(),
                  messages: t.messages.map((m) => (m.id === assistantMsgId ? updater(m) : m)),
                }
              : t,
          ),
        );
      };

      const replyLocally = () => {
        const attachmentMatch = lastUserText.match(/\[Attached file:\s*([^\]]+)\]/);
        const cleanedPrompt = lastUserText.replace(/\n\n\[Attached file:[\s\S]*$/, '').trim();
        const localText = generateLocalKirwaReply({
          prompt: cleanedPrompt || lastUserText,
          school,
          session,
          attachmentName: attachmentMatch?.[1]?.trim(),
        });
        setLastEngineUsed({ engine: 'local', model: 'built-in-school-analytics' });
        updateAssistant((m) => ({ ...m, text: localText, error: undefined }));
      };

      // Static hosts (e.g. GitHub Pages) have no /api server — answer immediately without triggering 405
      if (serverAvailable === false || (aiStatus && !aiStatus.geminiConfigured)) {
        try {
          replyLocally();
        } finally {
          if (abortRef.current === controller) {
            abortRef.current = null;
            setStreaming(false);
          }
        }
        return;
      }

      try {
        const response = await fetch('/api/kirwa-ai/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            messages: historyForApi,
            schoolContext: contextToSend,
            userName: session.name,
            userRole: ROLE_LABELS[session.role],
          }),
          signal: controller.signal,
        });

        const contentType = response.headers.get('content-type') || '';
        const staticHostError =
          response.status === 404 ||
          response.status === 405 ||
          response.status === 501 ||
          contentType.includes('text/html');

        if (staticHostError) {
          setServerAvailable(false);
          replyLocally();
          return;
        }

        if (!response.ok || !response.body) {
          replyLocally();
          return;
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let receivedAny = false;

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const events = buffer.split(/\r?\n\r?\n/);
          buffer = events.pop() || '';

          for (const rawEvent of events) {
            const dataLines = rawEvent
              .split(/\r?\n/)
              .filter((l) => l.startsWith('data:'))
              .map((l) => l.slice(5).trim());

            for (const data of dataLines) {
              if (!data || data === '[DONE]') continue;
              try {
                const parsed = JSON.parse(data) as {
                  delta?: string;
                  error?: string;
                  meta?: { engine: 'gemini'; model: string };
                };
                if (parsed.meta) {
                  setLastEngineUsed(parsed.meta);
                  continue;
                }
                if (parsed.error) {
                  if (!receivedAny) {
                    replyLocally();
                    return;
                  }
                  updateAssistant((m) => ({ ...m, error: parsed.error }));
                  return;
                }
                if (parsed.delta) {
                  receivedAny = true;
                  updateAssistant((m) => ({ ...m, text: m.text + parsed.delta, error: undefined }));
                }
              } catch {
                // skip malformed chunk
              }
            }
          }
        }

        if (!receivedAny) {
          replyLocally();
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setServerAvailable(false);
        replyLocally();
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
          setStreaming(false);
        }
      }
    },
    [
      accessibleClasses.length,
      accessibleStudents.length,
      aiStatus,
      school,
      schoolContext,
      serverAvailable,
      session,
    ],
  );

  const handleSend = useCallback(
    async (textOverride?: string) => {
      const baseText = (textOverride ?? draft).trim();
      if ((!baseText && !attachedFile) || streaming) return;

      const displayText = baseText || `Please analyze the attached file: ${attachedFile?.name}`;
      const apiText = attachedFile
        ? `${displayText}\n\n[Attached file: ${attachedFile.name}]\n${attachedFile.content}`
        : displayText;

      const now = Date.now();
      const userMsg: ChatMessage = {
        id: makeId('usr'),
        role: 'user',
        text: displayText,
        attachmentName: attachedFile?.name,
        createdAt: now,
      };
      const assistantMsg: ChatMessage = {
        id: makeId('ast'),
        role: 'assistant',
        text: '',
        createdAt: now,
      };

      let targetThreadId = activeThreadId;
      let historyForApi: Array<{ role: 'user' | 'assistant'; text: string }> = [];

      if (!targetThreadId || !threads.some((t) => t.id === targetThreadId)) {
        targetThreadId = makeId('thr');
        const newThread: ChatThread = {
          id: targetThreadId,
          title: buildThreadTitle(displayText),
          messages: [userMsg, assistantMsg],
          createdAt: now,
          updatedAt: now,
        };
        historyForApi = [{ role: 'user', text: apiText }];
        setThreads((prev) => [newThread, ...prev].slice(0, MAX_THREADS));
        setActiveThreadId(targetThreadId);
      } else {
        const currentThread = threads.find((t) => t.id === targetThreadId);
        const existingMsgs = (currentThread?.messages || []).filter((m) => !m.error && m.text.trim());
        historyForApi = [
          ...existingMsgs.map((m) => ({ role: m.role, text: m.text })),
          { role: 'user', text: apiText },
        ];
        setThreads((prev) =>
          prev
            .map((t) =>
              t.id === targetThreadId
                ? { ...t, updatedAt: now, messages: [...t.messages, userMsg, assistantMsg] }
                : t,
            )
            .sort((a, b) => b.updatedAt - a.updatedAt),
        );
      }

      setDraft('');
      setAttachedFile(null);
      setEmojiOpen(false);
      setSnapshotsOpen(false);
      setHistoryOpen(false);
      await runStream(targetThreadId, historyForApi, assistantMsg.id);
    },
    [activeThreadId, attachedFile, draft, runStream, streaming, threads],
  );

  const handleRegenerate = useCallback(
    async (assistantMsgId: string) => {
      if (!activeThread || streaming) return;
      const idx = activeThread.messages.findIndex((m) => m.id === assistantMsgId);
      if (idx <= 0) return;

      const prior = activeThread.messages
        .slice(0, idx)
        .filter((m) => !m.error && m.text.trim())
        .map((m) => ({ role: m.role, text: m.text }));
      if (prior.length === 0 || prior[prior.length - 1].role !== 'user') return;

      setThreads((prev) =>
        prev.map((t) =>
          t.id === activeThread.id
            ? {
                ...t,
                updatedAt: Date.now(),
                messages: t.messages.map((m) =>
                  m.id === assistantMsgId ? { ...m, text: '', error: undefined } : m,
                ),
              }
            : t,
        ),
      );
      await runStream(activeThread.id, prior, assistantMsgId);
    },
    [activeThread, runStream, streaming],
  );

  const handleFileAttach = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 120 * 1024) {
      setAttachedFile({
        name: file.name,
        content: `[File "${file.name}" is ${(file.size / 1024).toFixed(0)}KB. Only the first 12,000 characters are read.]`,
      });
    }
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result || '').slice(0, 12000);
      setAttachedFile({ name: file.name, content });
    };
    reader.readAsText(file);
  };

  const handleCopy = useCallback(async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
    } catch {
      // clipboard unavailable
    }
  }, []);

  const handleCopyFullChat = useCallback(async () => {
    if (messages.length === 0) return;
    const transcript = messages
      .map((m) => `[${formatClock(m.createdAt)}] ${m.role === 'user' ? session.name : 'Kirwa AI'}: ${m.text}`)
      .join('\n\n');
    await handleCopy('full_chat', transcript);
    setMenuOpen(false);
  }, [handleCopy, messages, session.name]);

  const handleSpeak = useCallback(
    (msg: ChatMessage) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      if (speakingId === msg.id) {
        window.speechSynthesis.cancel();
        setSpeakingId(null);
        return;
      }
      window.speechSynthesis.cancel();
      const plain = msg.text.replace(/```[\s\S]*?```/g, '').replace(/[*_`>#|]+/g, ' ').replace(/\s+/g, ' ').trim();
      if (!plain) return;
      const u = new SpeechSynthesisUtterance(plain);
      u.lang = 'en-KE';
      u.onend = () => setSpeakingId(null);
      u.onerror = () => setSpeakingId(null);
      setSpeakingId(msg.id);
      window.speechSynthesis.speak(u);
    },
    [speakingId],
  );

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  const latestAssistantId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].role === 'assistant') return messages[i].id;
    }
    return null;
  }, [messages]);

  // Group messages by day so we render centered crisp date pills like "Today"
  const groupedMessages = useMemo(() => {
    const groups: Array<{ dateLabel: string; items: ChatMessage[] }> = [];
    for (const msg of messages) {
      const label = formatDateLabel(msg.createdAt);
      const last = groups[groups.length - 1];
      if (last && last.dateLabel === label) {
        last.items.push(msg);
      } else {
        groups.push({ dateLabel: label, items: [msg] });
      }
    }
    return groups;
  }, [messages]);

  return (
    <div className="relative mx-auto flex h-[calc(100vh-8rem)] min-h-[560px] max-h-[880px] max-w-[980px] overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_2px_12px_rgba(11,29,46,0.06)]">
      {/* Saved Chats Slide-Over Drawer */}
      {historyOpen && (
        <div
          className="absolute inset-0 z-30 bg-[#111827]/30 backdrop-blur-[1px]"
          onClick={() => setHistoryOpen(false)}
        />
      )}
      <aside
        className={`absolute inset-y-0 left-0 z-40 flex w-[280px] flex-col border-r border-slate-200 bg-white shadow-xl transition-transform duration-200 ${
          historyOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-14 items-center justify-between border-b border-slate-200 px-4">
          <div className="flex items-center gap-2">
            <KirwaAIRing size={24} />
            <span className="font-display text-sm font-semibold text-[#111B21]">Chats</span>
          </div>
          <button
            type="button"
            onClick={() => setHistoryOpen(false)}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
            aria-label="Close chats"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-3">
          <button
            type="button"
            onClick={handleNewChat}
            className="flex w-full items-center justify-center gap-2 rounded-full bg-[#00A884] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#008F6F]"
          >
            <MessageSquarePlus className="h-4 w-4" />
            New Chat
          </button>
        </div>

        <div className="flex-1 space-y-1 overflow-y-auto px-2.5 pb-4">
          {threads.length === 0 ? (
            <p className="px-3 py-6 text-center text-xs text-slate-400">
              No saved conversations yet.
            </p>
          ) : (
            threads.map((t) => {
              const active = t.id === activeThreadId;
              return (
                <div
                  key={t.id}
                  className={`group flex items-center gap-1 rounded-xl px-3 py-2 transition-colors ${
                    active ? 'bg-[#E7F8F3] text-[#111B21]' : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (t.id !== activeThreadId) {
                        stopStreaming();
                        setActiveThreadId(t.id);
                      }
                      setHistoryOpen(false);
                    }}
                    className="min-w-0 flex-1 text-left"
                  >
                    <p className="truncate text-[12.5px] font-medium">{t.title}</p>
                    <p className="text-[10.5px] text-slate-400">{formatRelativeDate(t.updatedAt)}</p>
                  </button>
                  <button
                    type="button"
                    onClick={(e) => handleDeleteThread(t.id, e)}
                    className="rounded-lg p-1.5 text-slate-400 opacity-60 hover:bg-rose-50 hover:text-rose-600 group-hover:opacity-100"
                    aria-label="Delete chat"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* Main Chat Window */}
      <div className="relative flex min-w-0 flex-1 flex-col">
        {/* Clean White Meta AI–Style Top Header */}
        <header className="relative z-20 flex h-15 shrink-0 items-center justify-between gap-2 border-b border-slate-200/80 bg-white px-3 sm:px-4">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setHistoryOpen(true)}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#111B21] transition-colors hover:bg-slate-100"
              title="Saved conversations"
              aria-label="Open saved conversations"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>

            <KirwaAIRing size={34} />

            <div className="min-w-0 pl-0.5">
              <div className="flex items-center gap-1">
                <span className="truncate font-display text-[15.5px] font-semibold text-[#111B21]">
                  Kirwa AI
                </span>
                <BadgeCheck className="h-4.5 w-4.5 shrink-0 fill-[#1D9BF0] text-white" />
              </div>
              <p className="truncate text-[11px] text-slate-500">
                {streaming
                  ? 'typing…'
                  : `${school.profile.name} · Online`}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {/* School Data Access Badge Button */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setInfoOpen((v) => !v);
                  setMenuOpen(false);
                }}
                title="Live school account data access"
                aria-label="Live school account data access"
                className="flex h-9 w-9 items-center justify-center rounded-full text-[#111B21] transition-colors hover:bg-slate-100"
              >
                <div className="relative">
                  <ShieldCheck className="h-5 w-5" />
                  <Lock className="absolute -right-1 -bottom-0.5 h-2.5 w-2.5 rounded-full bg-white text-[#111B21]" />
                </div>
              </button>

              {infoOpen && (
                <div className="absolute top-11 right-0 z-40 w-72 rounded-2xl border border-slate-200 bg-white p-3.5 text-xs shadow-xl">
                  <p className="font-display text-sm font-semibold text-[#111B21]">
                    Connected School Account
                  </p>
                  <p className="mt-0.5 text-slate-500">
                    Kirwa AI reads live records for <strong className="text-[#111B21]">{school.profile.name}</strong> ({school.code}).
                  </p>
                  <div className="mt-3 grid grid-cols-2 gap-1.5 text-[11px]">
                    <div className="rounded-lg bg-slate-50 px-2.5 py-1.5">
                      <span className="text-slate-500">Classes:</span>{' '}
                      <strong className="tabular-nums text-[#111B21]">{accessibleClasses.length}</strong>
                    </div>
                    <div className="rounded-lg bg-slate-50 px-2.5 py-1.5">
                      <span className="text-slate-500">Learners:</span>{' '}
                      <strong className="tabular-nums text-[#111B21]">{accessibleStudents.length}</strong>
                    </div>
                    <div className="rounded-lg bg-slate-50 px-2.5 py-1.5">
                      <span className="text-slate-500">Staff:</span>{' '}
                      <strong className="tabular-nums text-[#111B21]">{school.staff.length + 1}</strong>
                    </div>
                    <div className="rounded-lg bg-slate-50 px-2.5 py-1.5">
                      <span className="text-slate-500">Exams:</span>{' '}
                      <strong className="tabular-nums text-[#111B21]">{school.exams.length}</strong>
                    </div>
                    <div className="rounded-lg bg-slate-50 px-2.5 py-1.5">
                      <span className="text-slate-500">Attendance:</span>{' '}
                      <strong className="tabular-nums text-[#111B21]">{school.attendance.length}</strong>
                    </div>
                    <div className="rounded-lg bg-slate-50 px-2.5 py-1.5">
                      <span className="text-slate-500">Books:</span>{' '}
                      <strong className="tabular-nums text-[#111B21]">{school.books.length}</strong>
                    </div>
                  </div>
                  <p className="mt-2.5 text-[10.5px] leading-snug text-slate-400">
                    Also includes releases, {canSeeFees ? 'fees, payroll, ' : ''}discipline, homework, schemes, competencies, timetable, inventory, announcements & calendar.
                  </p>

                  <div className="mt-3 border-t border-slate-100 pt-2.5">
                    <p className="text-[11px] font-semibold text-[#111B21]">AI Engine</p>
                    <p className="mt-0.5 text-[10.5px] text-slate-500">
                      {serverAvailable && aiStatus?.geminiConfigured
                        ? `Gemini connected (${aiStatus.geminiModel || 'gemini-3.5-flash-lite'}) with offline fallback.`
                        : 'Built-in School Analytics active (reads live Firestore data directly, works offline).'}
                    </p>
                    {lastEngineUsed && (
                      <p className="mt-1.5 text-[10px] text-slate-400">
                        Last reply:{' '}
                        {lastEngineUsed.engine === 'local'
                          ? 'Built-in School Analytics'
                          : `Gemini (${lastEngineUsed.model})`}
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* 3-Dot Overflow Menu */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setMenuOpen((v) => !v);
                  setInfoOpen(false);
                }}
                title="More options"
                aria-label="More options"
                className="flex h-9 w-9 items-center justify-center rounded-full text-[#111B21] transition-colors hover:bg-slate-100"
              >
                <MoreVertical className="h-5 w-5" />
              </button>

              {menuOpen && (
                <div className="absolute top-11 right-0 z-40 w-48 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 text-xs shadow-xl">
                  <button
                    type="button"
                    onClick={handleNewChat}
                    className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-[#111B21] hover:bg-slate-50"
                  >
                    <MessageSquarePlus className="h-3.5 w-3.5 text-slate-500" />
                    New chat
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setHistoryOpen(true);
                      setMenuOpen(false);
                    }}
                    className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-[#111B21] hover:bg-slate-50"
                  >
                    <Users className="h-3.5 w-3.5 text-slate-500" />
                    Saved chats ({threads.length})
                  </button>
                  {messages.length > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleCopyFullChat()}
                        className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-[#111B21] hover:bg-slate-50"
                      >
                        <Copy className="h-3.5 w-3.5 text-slate-500" />
                        Copy transcript
                      </button>
                      <button
                        type="button"
                        onClick={handleClearCurrentChat}
                        className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-rose-600 hover:bg-rose-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Clear chat
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Doodle Wallpaper Messages Area */}
        <div
          className="kirwa-chat-wallpaper flex-1 overflow-y-auto px-3 py-4 sm:px-6"
          onClick={() => {
            if (infoOpen) setInfoOpen(false);
            if (menuOpen) setMenuOpen(false);
            if (emojiOpen) setEmojiOpen(false);
            if (snapshotsOpen) setSnapshotsOpen(false);
          }}
        >
          {messages.length === 0 ? (
            <div className="mx-auto flex h-full max-w-[540px] flex-col items-center justify-center py-4 text-center">
              <div className="mb-3 rounded-lg bg-white/95 px-3 py-1 text-[11px] font-medium text-slate-600 shadow-[0_1px_2px_rgba(11,29,46,0.08)]">
                Today
              </div>
              <div className="mb-3 rounded-full bg-white p-3 shadow-sm ring-1 ring-slate-200/70">
                <KirwaAIRing size={46} />
              </div>
              <h2 className="font-display text-xl font-semibold text-[#111B21]">
                Ask Kirwa AI anything
              </h2>
              <p className="mt-1 max-w-[380px] text-xs leading-relaxed text-slate-600">
                I know your full {school.profile.name} account—classes, learners, marks, releases, {canSeeFees ? 'fees, ' : ''}attendance, staff, discipline, and library.
              </p>

              <div className="mt-5 grid w-full grid-cols-1 gap-2 sm:grid-cols-2">
                {quickPrompts.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.label}
                      type="button"
                      onClick={() => void handleSend(item.prompt)}
                      className="flex items-center gap-2.5 rounded-xl bg-white/95 px-3.5 py-2.5 text-left text-xs font-medium text-[#111B21] shadow-[0_1px_2px_rgba(11,29,46,0.08)] transition-all hover:bg-white hover:shadow-md"
                    >
                      <Icon className="h-4 w-4 shrink-0 text-[#00A884]" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="mx-auto max-w-[780px] space-y-3 pb-2">
              {groupedMessages.map((group) => (
                <div key={group.dateLabel} className="space-y-2.5">
                  <div className="flex justify-center py-1">
                    <span className="rounded-lg bg-white/95 px-3 py-1 text-[11px] font-medium text-slate-600 shadow-[0_1px_2px_rgba(11,29,46,0.08)]">
                      {group.dateLabel}
                    </span>
                  </div>

                  {group.items.map((msg) => {
                    const isUser = msg.role === 'user';
                    const isLastAssistant = !isUser && msg.id === latestAssistantId;
                    const isWaitingFirstToken = streaming && isLastAssistant && !msg.text && !msg.error;

                    if (isUser) {
                      return (
                        <div key={msg.id} className="flex justify-end">
                          <div className="group relative max-w-[82%] rounded-2xl rounded-tr-[4px] bg-[#D9FDD3] px-3.5 py-2 text-[#111B21] shadow-[0_1px_1.5px_rgba(11,29,46,0.12)] sm:max-w-[72%]">
                            {msg.attachmentName && (
                              <div className="mb-1 inline-flex items-center gap-1 rounded-md bg-black/5 px-2 py-0.5 text-[10.5px] font-medium text-slate-700">
                                <Paperclip className="h-3 w-3" />
                                {msg.attachmentName}
                              </div>
                            )}
                            <p className="text-[13.5px] leading-[1.48] whitespace-pre-wrap break-words">
                              {msg.text}
                              <span className="inline-flex items-center gap-0.5 align-bottom pl-2.5 text-[10.5px] text-slate-500 whitespace-nowrap">
                                <span className="tabular-nums">{formatClock(msg.createdAt)}</span>
                                <CheckCheck className="h-3.5 w-3.5 text-[#34B7F1]" />
                              </span>
                            </p>
                          </div>
                        </div>
                      );
                    }

                    // Clean iconic white typing bubble with ••• matching the reference screenshot
                    if (isWaitingFirstToken) {
                      return (
                        <div key={msg.id} className="flex justify-start">
                          <div
                            className="inline-flex items-center gap-1.5 rounded-2xl rounded-tl-[4px] bg-white px-4 py-3 shadow-[0_1px_2px_rgba(11,29,46,0.12)]"
                            aria-label="Kirwa AI is typing"
                          >
                            <span className="kirwa-dot-1 h-2 w-2 rounded-full bg-slate-600" />
                            <span className="kirwa-dot-2 h-2 w-2 rounded-full bg-slate-600" />
                            <span className="kirwa-dot-3 h-2 w-2 rounded-full bg-slate-600" />
                          </div>
                        </div>
                      );
                    }

                    return (
                      <div key={msg.id} className="flex justify-start">
                        <div className="group relative max-w-[88%] rounded-2xl rounded-tl-[4px] bg-white px-3.5 py-2.5 text-[#111B21] shadow-[0_1px_2px_rgba(11,29,46,0.1)] sm:max-w-[78%]">
                          {msg.error ? (
                            <div className="space-y-2 text-[13px] text-rose-700">
                              <p>{msg.error}</p>
                              <button
                                type="button"
                                onClick={() => void handleRegenerate(msg.id)}
                                className="inline-flex items-center gap-1 rounded-lg bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-100"
                              >
                                <RefreshCw className="h-3 w-3" />
                                Retry
                              </button>
                            </div>
                          ) : (
                            <MarkdownMessage content={msg.text} />
                          )}

                          <div className="mt-1 flex items-center justify-between gap-3">
                            <div className="flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                              {!msg.error && msg.text && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => void handleCopy(msg.id, msg.text)}
                                    className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                                    title="Copy reply"
                                  >
                                    {copiedId === msg.id ? (
                                      <Check className="h-3 w-3 text-[#00A884]" />
                                    ) : (
                                      <Copy className="h-3 w-3" />
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleSpeak(msg)}
                                    className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                                    title={speakingId === msg.id ? 'Stop reading' : 'Read aloud'}
                                  >
                                    {speakingId === msg.id ? (
                                      <VolumeX className="h-3 w-3 text-[#00A884]" />
                                    ) : (
                                      <Volume2 className="h-3 w-3" />
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleRegenerate(msg.id)}
                                    className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                                    title="Regenerate"
                                  >
                                    <RefreshCw className="h-3 w-3" />
                                  </button>
                                </>
                              )}
                            </div>
                            <span className="text-[10.5px] text-slate-400 tabular-nums">
                              {formatClock(msg.createdAt)}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))}
              <div ref={scrollEndRef} />
            </div>
          )}
        </div>

        {/* Floating WhatsApp / Meta AI–Style Rounded Pill Composer */}
        <div className="kirwa-chat-wallpaper relative shrink-0 px-2.5 pb-3 pt-1.5 sm:px-4">
          {attachedFile && (
            <div className="mb-2 flex items-center justify-between gap-2 rounded-xl bg-white px-3 py-1.5 text-xs shadow-sm">
              <span className="flex min-w-0 items-center gap-1.5 truncate font-medium text-[#111B21]">
                <Paperclip className="h-3.5 w-3.5 shrink-0 text-[#00A884]" />
                {attachedFile.name}
              </span>
              <button
                type="button"
                onClick={() => setAttachedFile(null)}
                className="rounded p-0.5 text-slate-400 hover:text-slate-700"
                aria-label="Remove attachment"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Emoji Picker Popover */}
          {emojiOpen && (
            <div className="absolute bottom-16 left-3 z-30 grid grid-cols-8 gap-1 rounded-2xl border border-slate-200 bg-white p-2 shadow-xl">
              {QUICK_EMOJIS.map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => {
                    setDraft((d) => `${d}${em}`);
                    setEmojiOpen(false);
                    textareaRef.current?.focus();
                  }}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-lg hover:bg-slate-100"
                >
                  {em}
                </button>
              ))}
            </div>
          )}

          {/* School Account Snapshot Picker Popover */}
          {snapshotsOpen && (
            <div className="absolute bottom-16 right-14 z-30 w-64 overflow-hidden rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl">
              <p className="px-2.5 py-1.5 text-[11px] font-semibold text-slate-500">
                Quick school questions
              </p>
              {quickPrompts.map((q) => {
                const Icon = q.icon;
                return (
                  <button
                    key={q.label}
                    type="button"
                    onClick={() => {
                      setSnapshotsOpen(false);
                      void handleSend(q.prompt);
                    }}
                    className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-[#111B21] hover:bg-slate-50"
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0 text-[#00A884]" />
                    <span className="truncate">{q.label}</span>
                  </button>
                );
              })}
            </div>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept=".txt,.csv,.json,.md"
            className="hidden"
            onChange={handleFileAttach}
          />

          <div className="flex items-end gap-2">
            {/* Rounded Pill Input */}
            <div className="flex min-w-0 flex-1 items-end gap-1 rounded-[26px] bg-white px-2 py-1.5 shadow-[0_1px_5px_rgba(11,29,46,0.12)]">
              <button
                type="button"
                onClick={() => {
                  setEmojiOpen((v) => !v);
                  setSnapshotsOpen(false);
                }}
                title="Emoji"
                aria-label="Insert emoji"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700"
              >
                <Smile className="h-5 w-5" />
              </button>

              <textarea
                ref={textareaRef}
                rows={1}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Message"
                className="max-h-28 min-w-0 flex-1 resize-none bg-transparent py-2 text-[14.5px] leading-snug text-[#111B21] placeholder:text-slate-500 focus:outline-none"
              />

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                title="Attach TXT, CSV, or JSON note"
                aria-label="Attach file"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700"
              >
                <Paperclip className="h-5 w-5" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setSnapshotsOpen((v) => !v);
                  setEmojiOpen(false);
                }}
                title="Quick school account snapshots"
                aria-label="Quick school questions"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700"
              >
                <Camera className="h-5 w-5" />
              </button>
            </div>

            {/* Right Circular Action Button (Stop square when thinking/streaming, Send when ready) */}
            {streaming ? (
              <button
                type="button"
                onClick={stopStreaming}
                title="Stop response"
                aria-label="Stop response"
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white text-[#111B21] shadow-[0_1px_5px_rgba(11,29,46,0.18)] transition-transform hover:scale-105"
              >
                <Square className="h-4 w-4 fill-[#111B21]" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleSend()}
                disabled={!draft.trim() && !attachedFile}
                title="Send message"
                aria-label="Send message"
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#00A884] text-white shadow-[0_1px_5px_rgba(0,168,132,0.35)] transition-all hover:bg-[#008F6F] disabled:opacity-60"
              >
                <Send className="h-5 w-5 translate-x-[1px]" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

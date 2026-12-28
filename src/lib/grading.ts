import { CurriculumSystem, GradingScale, SchoolData, StudentRecord } from '../types/kirwa';

export function computePct(raw: number, outOf: number): number {
  if (!Number.isFinite(raw) || !Number.isFinite(outOf) || outOf <= 0) return 0;
  return Math.round((raw / outOf) * 100);
}

export function computeGrade(
  pct: number,
  system: CurriculumSystem,
  customScale?: GradingScale | null,
): string {
  if (system === 'CBC') {
    if (customScale) {
      const { EE, ME, AE } = customScale;
      if (pct >= EE + (100 - EE) / 2) return 'EE1';
      if (pct >= EE) return 'EE2';
      if (pct >= ME + (EE - ME) / 2) return 'ME1';
      if (pct >= ME) return 'ME2';
      if (pct >= AE + (ME - AE) / 2) return 'AE1';
      if (pct >= AE) return 'AE2';
      if (pct >= Math.max(1, AE / 2)) return 'BE1';
      return 'BE2';
    }
    if (pct >= 85) return 'EE1';
    if (pct >= 73) return 'EE2';
    if (pct >= 60) return 'ME1';
    if (pct >= 48) return 'ME2';
    if (pct >= 36) return 'AE1';
    if (pct >= 24) return 'AE2';
    if (pct >= 15) return 'BE1';
    return 'BE2';
  }

  if (pct >= 80) return 'A';
  if (pct >= 75) return 'A-';
  if (pct >= 70) return 'B+';
  if (pct >= 65) return 'B';
  if (pct >= 60) return 'B-';
  if (pct >= 55) return 'C+';
  if (pct >= 50) return 'C';
  if (pct >= 45) return 'C-';
  if (pct >= 40) return 'D+';
  if (pct >= 35) return 'D';
  if (pct >= 30) return 'D-';
  return 'E';
}

export function computeGradePoints(
  pct: number,
  system: CurriculumSystem,
  customScale?: GradingScale | null,
): number {
  const g = computeGrade(pct, system, customScale);
  if (system === 'CBC') {
    const map: Record<string, number> = {
      EE1: 8,
      EE2: 7,
      ME1: 6,
      ME2: 5,
      AE1: 4,
      AE2: 3,
      BE1: 2,
      BE2: 1,
    };
    return map[g] || 0;
  }
  const map: Record<string, number> = {
    A: 12,
    'A-': 11,
    'B+': 10,
    B: 9,
    'B-': 8,
    'C+': 7,
    C: 6,
    'C-': 5,
    'D+': 4,
    D: 3,
    'D-': 2,
    E: 1,
  };
  return map[g] || 0;
}

export function systemLabel(system: CurriculumSystem): string {
  return system === 'CBC' ? 'CBC / CBE' : '8-4-4';
}

export function cohortName(className: string): string {
  const m = String(className || '').match(/\b(grade\s*\d+|form\s*\d+|standard\s*\d+|class\s*\d+|pp\s*\d+)\b/i);
  if (!m) return className || 'Unclassified';
  return m[1]
    .replace(/\s+/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function groupClassesByCohort(school: SchoolData): Record<string, string[]> {
  const groups: Record<string, string[]> = {};
  Object.keys(school.classes || {}).forEach((name) => {
    const key = cohortName(name);
    if (!groups[key]) groups[key] = [];
    groups[key].push(name);
  });
  return groups;
}

export interface ComputedSubjectRow {
  sub: string;
  raw: number;
  out: number;
  pct: number | null;
  entries: number;
}

export interface ComputedLearnerRow {
  student: StudentRecord;
  className: string;
  system: CurriculumSystem;
  subjectMarks: ComputedSubjectRow[];
  recorded: number;
  total: number;
  possible: number;
  overall: number | null;
  grade: string;
  points: number;
  position: number | string;
}

export function computeCohortRows(
  school: SchoolData,
  classNames: string[],
  examNames: string[],
): { rows: ComputedLearnerRow[]; subjects: string[]; system: CurriculumSystem } {
  const system: CurriculumSystem = school.classes[classNames[0]]?.system || 'CBC';
  const subjects = Array.from(
    new Set(classNames.flatMap((cn) => school.classes[cn]?.subjects || [])),
  );
  const learners: Array<{ student: StudentRecord; className: string; system: CurriculumSystem }> = [];
  classNames.forEach((cn) => {
    const cls = school.classes[cn];
    if (!cls) return;
    Object.values(cls.students || {}).forEach((student) => {
      learners.push({ student, className: cn, system: cls.system });
    });
  });

  const rows: ComputedLearnerRow[] = learners.map(({ student, className, system: stuSys }) => {
    const subjectMarks: ComputedSubjectRow[] = subjects.map((sub) => {
      const entries = examNames
        .map((ex) => student.marks?.[ex]?.[sub])
        .filter((m): m is NonNullable<typeof m> => Boolean(m));
      if (entries.length === 0) {
        return { sub, raw: 0, out: 0, pct: null, entries: 0 };
      }
      const raw = entries.reduce((a, m) => a + Number(m.raw || 0), 0);
      const out = entries.reduce((a, m) => a + Number(m.outOf || 100), 0);
      const pct = out > 0 ? Math.round((raw / out) * 100) : null;
      return { sub, raw, out, pct, entries: entries.length };
    });

    const recordedList = subjectMarks.filter((m) => m.pct !== null);
    const total = recordedList.reduce((a, m) => a + (m.pct || 0), 0);
    const possible = subjects.length * 100;
    const overall = recordedList.length > 0
      ? Math.round(recordedList.reduce((a, m) => a + (m.pct || 0), 0) / recordedList.length)
      : null;
    const points = recordedList.reduce(
      (a, m) => a + computeGradePoints(m.pct || 0, stuSys, school.gradingScale),
      0,
    );

    return {
      student,
      className,
      system: stuSys,
      subjectMarks,
      recorded: recordedList.length,
      total,
      possible,
      overall,
      grade: overall === null ? '—' : computeGrade(overall, stuSys, school.gradingScale),
      points,
      position: '—',
    };
  });

  rows.sort(
    (a, b) =>
      (b.overall ?? -1) - (a.overall ?? -1) ||
      a.student.name.localeCompare(b.student.name),
  );

  let lastScore: number | null = null;
  let pos = 0;
  rows.forEach((r, idx) => {
    if (r.overall === null) {
      r.position = '—';
      return;
    }
    if (lastScore === null || r.overall !== lastScore) {
      pos = idx + 1;
      lastScore = r.overall;
    }
    r.position = pos;
  });

  return { rows, subjects, system };
}

export function subjectComment(pct: number | null): string {
  if (pct === null || !Number.isFinite(pct)) return 'Mark not recorded; follow-up required.';
  if (pct >= 85) return 'Excellent understanding; keep it up.';
  if (pct >= 73) return 'Very good progress; maintain the effort.';
  if (pct >= 60) return 'Good work; regular practice will lift this further.';
  if (pct >= 48) return 'Fair progress; consistent revision is recommended.';
  if (pct >= 36) return 'Needs more guided practice on challenging areas.';
  if (pct >= 24) return 'Needs improvement; seek teacher support regularly.';
  return 'Requires focused support and close follow-up.';
}

export function automaticRemark(
  row: ComputedLearnerRow,
  role: 'class' | 'hod' | 'principal',
): string {
  const v = row.overall;
  if (v === null) {
    if (role === 'class') return 'Some assessment marks are missing and should be followed up.';
    if (role === 'hod') return 'Please verify outstanding subject entries before final review.';
    return 'A full remark will follow once all assessment marks are verified.';
  }
  const scored = row.subjectMarks.filter((m) => m.pct !== null).sort((a, b) => (b.pct ?? 0) - (a.pct ?? 0));
  const bestText = scored.slice(0, 2).map((x) => `${x.sub} (${x.pct}%)`).join(' and ') || 'recorded areas';
  const needText = scored.slice(-2).reverse().map((x) => `${x.sub} (${x.pct}%)`).join(' and ') || 'key areas';

  if (role === 'class') {
    if (v >= 85) return `Outstanding performance with strong results in ${bestText}. Keep sustaining this standard.`;
    if (v >= 73) return `Very good progress, especially in ${bestText}. Give extra focus to ${needText}.`;
    if (v >= 60) return `Good progress overall. Build on ${bestText} and schedule steady revision in ${needText}.`;
    if (v >= 48) return `Satisfactory effort. Focused practice in ${needText} and timely assignments will help.`;
    if (v >= 36) return `Some progress shown, though extra guided revision is needed in ${needText}.`;
    return `Focused academic support is needed, especially in ${needText}, with close school-home follow-up.`;
  }
  if (role === 'hod') {
    if (v >= 73) return `Strong achievement. Provide enrichment tasks while monitoring ${needText}.`;
    if (v >= 48) return `Developing performance. Coordinate targeted remediation in ${needText}.`;
    return `Departmental follow-up and individual learner support are recommended in ${needText}.`;
  }
  if (v >= 85) return `Excellent achievement. Congratulations to ${row.student.name} and thank you for the home support.`;
  if (v >= 73) return `Very good progress. Continued encouragement and revision in ${needText} will raise achievement further.`;
  if (v >= 60) return `Good progress. Consistent attendance and extra practice in ${needText} are encouraged.`;
  if (v >= 48) return `Steady routine and closer support in ${needText} will strengthen results next cycle.`;
  return `Additional support at school and home is recommended, especially in ${needText}.`;
}

export type SmsTemplateMode = 'compact' | 'standard' | 'full';

export function normalizeKenyaPhone(raw: string): string {
  const digits = String(raw || '').replace(/[^0-9]/g, '');
  if (!digits) return '';
  if (digits.startsWith('254') && digits.length >= 12) return digits;
  if (digits.startsWith('0') && digits.length === 10) return '254' + digits.slice(1);
  if ((digits.startsWith('7') || digits.startsWith('1')) && digits.length === 9) {
    return '254' + digits;
  }
  return digits;
}

export function estimateSmsUnits(message: string): { chars: number; units: number } {
  const chars = message.length;
  if (chars === 0) return { chars: 0, units: 0 };
  const units = chars <= 160 ? 1 : Math.ceil(chars / 153);
  return { chars, units };
}

export function getPreviousExamNames(school: SchoolData, currentExams: string[]): string[] {
  if (currentExams.length === 0 || school.exams.length < 2) return [];
  const firstIdx = school.exams.findIndex((e) => currentExams.includes(e.name));
  if (firstIdx <= 0) return [];
  return [school.exams[firstIdx - 1].name];
}

export function computeLearnerExamAverage(
  student: StudentRecord,
  examName: string,
  subjects: string[],
): number | null {
  const vals = subjects
    .map((sub) => student.marks?.[examName]?.[sub]?.pct)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  if (vals.length === 0) return null;
  return Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);
}

export function computeSubjectBenchmarks(
  rows: ComputedLearnerRow[],
  subjects: string[],
): Record<string, { mean: number | null; count: number; ranks: Record<string, number> }> {
  const out: Record<string, { mean: number | null; count: number; ranks: Record<string, number> }> = {};
  subjects.forEach((sub) => {
    const entries = rows
      .map((r) => ({
        adm: r.student.adm,
        pct: r.subjectMarks.find((m) => m.sub === sub)?.pct ?? null,
      }))
      .filter((e): e is { adm: string; pct: number } => e.pct !== null);
    const mean = entries.length
      ? Math.round(entries.reduce((a, e) => a + e.pct, 0) / entries.length)
      : null;
    entries.sort((a, b) => b.pct - a.pct);
    const ranks: Record<string, number> = {};
    let lastPct: number | null = null;
    let pos = 0;
    entries.forEach((e, idx) => {
      if (lastPct === null || e.pct !== lastPct) {
        pos = idx + 1;
        lastPct = e.pct;
      }
      ranks[e.adm] = pos;
    });
    out[sub] = { mean, count: entries.length, ranks };
  });
  return out;
}

export function computeLearnerFeeBalance(school: SchoolData, adm: string, className: string): {
  scheduled: number;
  paid: number;
  balance: number;
} {
  const scheduled = school.fees.structures
    .filter((f) => f.className === className)
    .reduce((sum, f) => sum + Number(f.amount || 0), 0);
  const paid = school.fees.payments
    .filter((p) => p.adm === adm)
    .reduce((sum, p) => sum + Number(p.amount || 0), 0);
  return { scheduled, paid, balance: scheduled - paid };
}

export function gradingBandKey(system: CurriculumSystem, customScale?: GradingScale | null): string[] {
  if (system === 'CBC') {
    const ee = customScale?.EE ?? 73;
    const me = customScale?.ME ?? 48;
    const ae = customScale?.AE ?? 24;
    return [
      `EE1: ≥${Math.round(ee + (100 - ee) / 2)}%`,
      `EE2: ${ee}–${Math.round(ee + (100 - ee) / 2) - 1}%`,
      `ME1: ${Math.round(me + (ee - me) / 2)}–${ee - 1}%`,
      `ME2: ${me}–${Math.round(me + (ee - me) / 2) - 1}%`,
      `AE1: ${Math.round(ae + (me - ae) / 2)}–${me - 1}%`,
      `AE2: ${ae}–${Math.round(ae + (me - ae) / 2) - 1}%`,
      `BE: <${ae}%`,
    ];
  }
  return ['A: ≥80%', 'A-: 75–79%', 'B+: 70–74%', 'B: 65–69%', 'B-: 60–64%', 'C+: 55–59%', 'C: 50–54%', 'C-: 45–49%', 'D+: 40–44%', 'D: 35–39%', 'D-: 30–34%', 'E: <30%'];
}

export function buildParentSmsMessage(opts: {
  schoolName: string;
  schoolPhone?: string;
  studentName: string;
  adm: string;
  assessmentLabel: string;
  row: ComputedLearnerRow;
  classPos: number;
  classTotal: number;
  cohortPos: number;
  cohortTotal: number;
  classMean: number;
  prevOverall?: number | null;
  feeBalance?: number | null;
  attendanceSummary?: string;
  nextTermDate?: string;
  gradingScale?: GradingScale | null;
  template?: SmsTemplateMode;
}): string {
  const {
    schoolName,
    schoolPhone,
    studentName,
    adm,
    assessmentLabel,
    row,
    classPos,
    classTotal,
    cohortPos,
    cohortTotal,
    classMean,
    prevOverall,
    feeBalance,
    attendanceSummary,
    nextTermDate,
    gradingScale,
    template = 'standard',
  } = opts;

  const meanVal = row.overall ?? 0;
  const classDev = meanVal - Math.round(classMean);
  const prevDev =
    typeof prevOverall === 'number' && Number.isFinite(prevOverall)
      ? meanVal - prevOverall
      : null;
  const shortSchool = schoolName.length > 26 ? schoolName.slice(0, 26).trim() : schoolName;
  const firstName = studentName.split(' ')[0] || studentName;

  if (template === 'compact') {
    const compactSubs = row.subjectMarks
      .filter((m) => m.pct !== null)
      .map((m) => {
        const tag = m.sub.replace(/[^A-Za-z0-9]/g, '').slice(0, 3).toUpperCase();
        return `${tag}:${m.pct}${computeGrade(m.pct || 0, row.system, gradingScale)}`;
      })
      .join(' ');
    const devPart = prevDev === null ? '' : ` Dev:${prevDev >= 0 ? '+' : ''}${prevDev}%`;
    return `${shortSchool}: ${firstName}(${adm}) ${assessmentLabel} Mean:${meanVal}% ${row.grade} Pos:${classPos}/${classTotal} (Grp:${cohortPos}/${cohortTotal})${devPart}. ${compactSubs}`;
  }

  const subjectLines = row.subjectMarks
    .filter((m) => m.pct !== null)
    .map((m) => `${m.sub}: ${m.pct}% (${computeGrade(m.pct || 0, row.system, gradingScale)})`)
    .join('\n');
  const remark = automaticRemark(row, 'class');

  const lines: string[] = [
    `Dear Parent / Guardian of ${studentName},`,
    '',
    `${schoolName} — Official Results for ${studentName} (ADM ${adm})`,
    `Assessment: ${assessmentLabel}`,
    `Total: ${row.total}/${row.possible} | Mean: ${meanVal}% (${row.grade}) | Pts: ${row.points}`,
    `Stream Pos: ${classPos}/${classTotal} | Grade/Form Pos: ${cohortPos}/${cohortTotal}`,
    `vs Class Mean: ${classDev >= 0 ? '+' : ''}${classDev}%${prevDev === null ? '' : ` | vs Prev Exam: ${prevDev >= 0 ? '+' : ''}${prevDev}%`}`,
    '',
    'Subjects:',
    subjectLines || 'No marks recorded.',
    '',
    `Remark: ${remark}`,
  ];

  if (template === 'full') {
    if (attendanceSummary) lines.push(`Attendance: ${attendanceSummary}`);
    if (typeof feeBalance === 'number') {
      lines.push(
        feeBalance > 0
          ? `Fee Balance: KSh ${feeBalance.toLocaleString('en-KE')}`
          : feeBalance < 0
            ? `Fee Credit: KSh ${Math.abs(feeBalance).toLocaleString('en-KE')}`
            : 'Fee Balance: Cleared (KSh 0)',
      );
    }
    if (nextTermDate) lines.push(`Next Term Opens: ${nextTermDate}`);
  }

  lines.push('');
  lines.push(
    schoolPhone
      ? `For any inquiry, call ${schoolPhone}. — Head of Examinations, ${schoolName}`
      : `Thank you for partnering with us. — Head of Examinations, ${schoolName}`,
  );
  return lines.join('\n');
}

export function downloadCsv(filename: string, rows: Array<Array<string | number>>): void {
  const csv = rows
    .map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','))
    .join('\r\n');
  const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function stripSecretsForBackup(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripSecretsForBackup);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (/pass(word)?|pin|secret|token|credential|salt|hash/i.test(k)) continue;
      out[k] = stripSecretsForBackup(v);
    }
    return out;
  }
  return value;
}

export function downloadSchoolBackup(school: SchoolData): void {
  const clean = stripSecretsForBackup(school) as Record<string, unknown>;
  clean._backupInfo = {
    format: 'Kirwa Analytics JSON backup',
    schemaVersion: 3,
    exportedAt: new Date().toISOString(),
    secretsExcluded: true,
  };
  const blob = new Blob([JSON.stringify(clean, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${school.code || 'Kirwa'}_Analytics_Backup.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

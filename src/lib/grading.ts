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

export interface CohortGroup {
  key: string;
  grade: string;
  system: CurriculumSystem;
  label: string;
  classNames: string[];
}

export function groupClassesByCohortAndSystem(school: SchoolData): Record<string, CohortGroup> {
  const groups: Record<string, CohortGroup> = {};
  Object.entries(school.classes || {}).forEach(([name, cls]) => {
    const grade = cohortName(name);
    const system: CurriculumSystem = cls.system === '844' ? '844' : 'CBC';
    const key = `${grade}|${system}`;
    if (!groups[key]) {
      groups[key] = {
        key,
        grade,
        system,
        label: `${grade} · ${systemLabel(system)}`,
        classNames: [],
      };
    }
    groups[key].classNames.push(name);
  });

  const sortedEntries = Object.entries(groups).sort(([, a], [, b]) => {
    if (a.system !== b.system) return a.system.localeCompare(b.system);
    return a.grade.localeCompare(b.grade, undefined, { numeric: true, sensitivity: 'base' });
  });

  return Object.fromEntries(sortedEntries);
}

export const CBC_LEVELS = ['EE1', 'EE2', 'ME1', 'ME2', 'AE1', 'AE2', 'BE1', 'BE2'] as const;
export const GRADES_844 = ['A', 'A-', 'B+', 'B', 'B-', 'C+', 'C', 'C-', 'D+', 'D', 'D-', 'E'] as const;

export function computeLevelFromMeanPoints(
  meanPts: number,
  system: CurriculumSystem,
): string {
  if (!Number.isFinite(meanPts) || meanPts <= 0) return '—';
  if (system === 'CBC') {
    if (meanPts >= 7.5) return 'EE1';
    if (meanPts >= 6.5) return 'EE2';
    if (meanPts >= 5.5) return 'ME1';
    if (meanPts >= 4.5) return 'ME2';
    if (meanPts >= 3.5) return 'AE1';
    if (meanPts >= 2.5) return 'AE2';
    if (meanPts >= 1.5) return 'BE1';
    return 'BE2';
  }
  if (meanPts >= 11.5) return 'A';
  if (meanPts >= 10.5) return 'A-';
  if (meanPts >= 9.5) return 'B+';
  if (meanPts >= 8.5) return 'B';
  if (meanPts >= 7.5) return 'B-';
  if (meanPts >= 6.5) return 'C+';
  if (meanPts >= 5.5) return 'C';
  if (meanPts >= 4.5) return 'C-';
  if (meanPts >= 3.5) return 'D+';
  if (meanPts >= 2.5) return 'D';
  if (meanPts >= 1.5) return 'D-';
  return 'E';
}

export function performanceBandLabel(
  meanPts: number | null,
  system: CurriculumSystem,
): string {
  if (meanPts === null || !Number.isFinite(meanPts) || meanPts <= 0) return '—';
  if (system === 'CBC') {
    if (meanPts >= 6.5) return 'Exceeding Expectations';
    if (meanPts >= 4.5) return 'Meeting Expectations';
    if (meanPts >= 2.5) return 'Approaching Expectations';
    return 'Below Expectations';
  }
  if (meanPts >= 10.5) return 'Distinction';
  if (meanPts >= 7.5) return 'Credit';
  if (meanPts >= 4.5) return 'Pass';
  return 'Below Average';
}

export function formatNumTrim(val: number | null | undefined, maxDecimals = 2): string {
  if (typeof val !== 'number' || !Number.isFinite(val)) return '—';
  const rounded = Number(val.toFixed(maxDecimals));
  return String(rounded);
}

export function formatPoints(val: number | null | undefined, maxDecimals = 4): string {
  if (typeof val !== 'number' || !Number.isFinite(val)) return '—';
  const rounded = Number(val.toFixed(maxDecimals));
  return String(rounded);
}

export function extractStreamName(className: string): string {
  const c = cohortName(className);
  const cleaned = String(className || '')
    .replace(c, '')
    .replace(/^[\s\-–—·]+/, '')
    .trim();
  return cleaned || className;
}

export function getClassTeacherName(school: SchoolData, className: string): string {
  const cls = school.classes?.[className];
  if (cls?.teacherEmail) {
    const byEmail = school.staff.find(
      (s) => s.email?.toLowerCase() === cls.teacherEmail?.toLowerCase(),
    );
    if (byEmail?.name) return byEmail.name;
  }
  const ct = school.staff.find(
    (s) =>
      s.status === 'APPROVED' &&
      s.role === 'CT' &&
      (s.className || '').trim().toLowerCase() === className.trim().toLowerCase(),
  );
  if (ct?.name) return ct.name;
  const anyCt = school.staff.find(
    (s) =>
      s.role === 'CT' &&
      (s.className || '').trim().toLowerCase() === className.trim().toLowerCase(),
  );
  return anyCt?.name || '—';
}

export function getSubjectTeacherNames(
  school: SchoolData,
  classNames: string[],
  subject: string,
): string {
  const subLow = subject.trim().toLowerCase();
  const classSet = new Set(classNames.map((cn) => cn.trim().toLowerCase()));
  const names = new Set<string>();

  // Check timetable assignments for exact class + subject match
  (school.timetable || []).forEach((t) => {
    if (
      t.teacher?.trim() &&
      classSet.has((t.className || '').trim().toLowerCase()) &&
      (t.subject || '').trim().toLowerCase() === subLow
    ) {
      names.add(t.teacher.trim());
    }
  });

  // Check staff records matching subject (and class if specified)
  (school.staff || []).forEach((s) => {
    if (!s.name?.trim()) return;
    const sSub = (s.subject || '').trim().toLowerCase();
    if (!sSub) return;
    const subjectMatches = sSub === subLow || sSub.split(/[,;/]/).map((x) => x.trim()).includes(subLow);
    if (!subjectMatches) return;
    if (s.className?.trim()) {
      if (classSet.has(s.className.trim().toLowerCase())) {
        names.add(s.name.trim());
      }
    } else if (names.size === 0) {
      names.add(s.name.trim());
    }
  });

  if (names.size === 0) return '—';
  return Array.from(names).slice(0, 3).join(', ');
}

export function subjectCode(sub: string): string {
  const clean = String(sub || '').trim();
  const low = clean.toLowerCase();
  const map: Array<[RegExp, string]> = [
    [/^core\s*math/i, 'CMAT'],
    [/^essential\s*math/i, 'EMAT'],
    [/^math/i, 'MAT'],
    [/^eng/i, 'ENG'],
    [/^kis/i, 'KIS'],
    [/^community\s*service/i, 'CSL'],
    [/^bio/i, 'BIO'],
    [/^chem/i, 'CHE'],
    [/^phy/i, 'PHY'],
    [/^computer/i, 'COM'],
    [/^business/i, 'BST'],
    [/^geo/i, 'GEO'],
    [/^hist/i, 'HIS'],
    [/^c\.?r\.?e|christian/i, 'CRE'],
    [/^i\.?r\.?e|islam/i, 'IRE'],
    [/^h\.?r\.?e|hindu/i, 'HRE'],
    [/^agri/i, 'AGR'],
    [/^home\s*sci/i, 'HSC'],
    [/^french/i, 'FRE'],
    [/^german/i, 'GER'],
    [/^arabic/i, 'ARA'],
    [/^music/i, 'MUS'],
    [/^integrated\s*sci/i, 'INT'],
    [/^pre[\s-]*tech/i, 'PTCH'],
    [/^creative\s*art/i, 'CRT'],
    [/^social\s*st/i, 'SST'],
    [/^religious/i, 'REL'],
  ];
  for (const [rx, code] of map) {
    if (rx.test(low)) return code;
  }
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return words
      .map((w) => w[0])
      .join('')
      .toUpperCase()
      .slice(0, 4);
  }
  return clean.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 4) || clean;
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
  streamName: string;
  pathway: string;
  system: CurriculumSystem;
  subjectMarks: ComputedSubjectRow[];
  recorded: number;
  expectedSubjects: number;
  total: number;
  possible: number;
  overall: number | null;
  grade: string;
  points: number;
  meanPoints: number;
  position: number | string;
  streamPos: number | string;
  overallPos: number | string;
  pathwayPos: number | string;
  streamPathwayPos: number | string;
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
    const clsObj = school.classes[className];
    const pathway = (student.pathway || clsObj?.pathway || (stuSys === 'CBC' ? 'General' : '8-4-4')).trim();
    const subjectMarks: ComputedSubjectRow[] = subjects.map((sub) => {
      const entries = examNames
        .map((ex) => student.marks?.[ex]?.[sub])
        .filter((m): m is NonNullable<typeof m> => Boolean(m));
      if (entries.length === 0) {
        return { sub, raw: 0, out: 0, pct: null, entries: 0 };
      }
      const raw = entries.reduce((a, m) => a + Number(m.raw || 0), 0);
      const out = entries.reduce((a, m) => a + Number(m.outOf || 100), 0);
      const pct = out > 0 ? Math.round((raw / out) * 1000) / 10 : null;
      return { sub, raw, out, pct, entries: entries.length };
    });

    const recordedList = subjectMarks.filter((m) => m.pct !== null);
    const total = Math.round(recordedList.reduce((a, m) => a + (m.pct || 0), 0) * 10) / 10;
    const possible = Math.max(subjects.length, recordedList.length) * 100;
    const overall =
      recordedList.length > 0
        ? Math.round((total / recordedList.length) * 100) / 100
        : null;
    const points = recordedList.reduce(
      (a, m) => a + computeGradePoints(Math.round(m.pct || 0), stuSys, school.gradingScale),
      0,
    );
    const meanPoints = recordedList.length > 0 ? points / recordedList.length : 0;

    return {
      student,
      className,
      streamName: extractStreamName(className),
      pathway,
      system: stuSys,
      subjectMarks,
      recorded: recordedList.length,
      expectedSubjects: subjects.length,
      total,
      possible,
      overall,
      grade:
        overall === null
          ? '—'
          : stuSys === 'CBC'
            ? computeLevelFromMeanPoints(meanPoints, stuSys)
            : computeGrade(Math.round(overall), stuSys, school.gradingScale),
      points,
      meanPoints,
      position: '—',
      streamPos: '—',
      overallPos: '—',
      pathwayPos: '—',
      streamPathwayPos: '—',
    };
  });

  // Determine standard expected subject count per stream / cohort (mode of recorded count, or max recorded)
  const recordedCounts = rows.map((r) => r.recorded).filter((n) => n > 0);
  const fullSubjectTarget = recordedCounts.length > 0 ? Math.max(...recordedCounts) : subjects.length;
  rows.forEach((r) => {
    r.expectedSubjects = fullSubjectTarget;
    if (
      r.system === 'CBC' &&
      r.recorded > 0 &&
      fullSubjectTarget >= 2 &&
      r.recorded < fullSubjectTarget
    ) {
      r.grade = 'BE2';
    }
  });

  const isComplete = (r: ComputedLearnerRow) =>
    r.recorded > 0 && (fullSubjectTarget < 2 || r.recorded >= fullSubjectTarget);

  const compareRows = (a: ComputedLearnerRow, b: ComputedLearnerRow) => {
    const aHas = a.overall !== null ? 1 : 0;
    const bHas = b.overall !== null ? 1 : 0;
    if (aHas !== bHas) return bHas - aHas;

    const aComp = isComplete(a) ? 1 : 0;
    const bComp = isComplete(b) ? 1 : 0;
    if (aComp !== bComp) return bComp - aComp;

    if (a.system === 'CBC' && b.system === 'CBC') {
      if (b.points !== a.points) return b.points - a.points;
      if (b.total !== a.total) return b.total - a.total;
    } else {
      if ((b.overall ?? -1) !== (a.overall ?? -1)) return (b.overall ?? -1) - (a.overall ?? -1);
      if (b.points !== a.points) return b.points - a.points;
    }
    return a.student.name.localeCompare(b.student.name);
  };

  rows.sort(compareRows);

  const assignGroupRanks = (
    groupRows: ComputedLearnerRow[],
    setter: (r: ComputedLearnerRow, pos: number | string) => void,
  ) => {
    const sorted = [...groupRows].sort(compareRows);
    let lastKey = '';
    let pos = 0;
    sorted.forEach((r, idx) => {
      if (r.overall === null) {
        setter(r, '—');
        return;
      }
      const rankKey = !isComplete(r)
        ? 'INCOMPLETE'
        : r.system === 'CBC'
          ? `${r.points}|${r.total}`
          : `${r.overall}|${r.points}`;
      if (idx === 0 || rankKey !== lastKey) {
        pos = idx + 1;
        lastKey = rankKey;
      }
      setter(r, pos);
    });
  };

  // Overall cohort positions
  assignGroupRanks(rows, (r, p) => {
    r.overallPos = p;
    r.position = p;
  });

  // Stream positions
  const byStream = new Map<string, ComputedLearnerRow[]>();
  rows.forEach((r) => {
    if (!byStream.has(r.className)) byStream.set(r.className, []);
    byStream.get(r.className)!.push(r);
  });
  byStream.forEach((list) => {
    assignGroupRanks(list, (r, p) => {
      r.streamPos = p;
    });
  });

  // Pathway positions (cohort-wide)
  const byPathway = new Map<string, ComputedLearnerRow[]>();
  rows.forEach((r) => {
    const k = r.pathway.toLowerCase();
    if (!byPathway.has(k)) byPathway.set(k, []);
    byPathway.get(k)!.push(r);
  });
  byPathway.forEach((list) => {
    assignGroupRanks(list, (r, p) => {
      r.pathwayPos = p;
    });
  });

  // Stream + Pathway positions
  const byStreamPathway = new Map<string, ComputedLearnerRow[]>();
  rows.forEach((r) => {
    const k = `${r.className}|${r.pathway.toLowerCase()}`;
    if (!byStreamPathway.has(k)) byStreamPathway.set(k, []);
    byStreamPathway.get(k)!.push(r);
  });
  byStreamPathway.forEach((list) => {
    assignGroupRanks(list, (r, p) => {
      r.streamPathwayPos = p;
    });
  });

  return { rows, subjects, system };
}

export interface GradePerformanceRow {
  label: string;
  isTotal?: boolean;
  gradeTag: string;
  counts: Record<string, number>;
  xCount: number;
  yCount: number;
  entries: number;
  scored: number;
  meanMarks: number | null;
  meanPoints: number | null;
  prevMeanPoints: number | null;
  devPoints: number | null;
  levelCode: string;
  levelLabel: string;
}

export interface MostImprovedPaperRow {
  sub: string;
  prevPct: number | null;
  prevGrade: string;
  currPct: number | null;
  currGrade: string;
  pctChange: number | null;
  ptsChange: number | null;
}

export interface MostImprovedLearner {
  row: ComputedLearnerRow;
  prevRow: ComputedLearnerRow | null;
  prevExamLabel: string;
  currMeanPts: number;
  prevMeanPts: number | null;
  ptsGain: number | null;
  marksGain: number | null;
  papers: MostImprovedPaperRow[];
}

export interface SubjectFormAnalysisRow {
  sub: string;
  byForm: Record<
    string,
    { entries: number; meanMarks: number | null; meanPoints: number | null; levelCode: string }
  >;
  schoolEntries: number;
  schoolMeanMarks: number | null;
  schoolMeanPoints: number | null;
  schoolLevelCode: string;
  devPoints: number | null;
}

export interface SubjectClassTermMatrixRow {
  sub: string;
  byClass: Record<
    string,
    { entries: number; meanMarks: number | null; meanPoints: number | null; levelCode: string }
  >;
  endOfTermEntries: number;
  endOfTermMeanMarks: number | null;
  endOfTermMeanPoints: number | null;
  endOfTermLevelCode: string;
  endOfTermDevPoints: number | null;
}

export interface ReleaseMeritReportData {
  system: CurriculumSystem;
  classNames: string[];
  formLabels: string[];
  subjects: string[];
  examNames: string[];
  termExams: string[];
  prevExamLabel: string;
  rows: ComputedLearnerRow[];
  prevRows: ComputedLearnerRow[];
  totalStudents: number;
  scoredStudents: number;
  incompleteStudents: number;
  schoolMeanMarks: number | null;
  schoolMeanPoints: number | null;
  schoolLevelCode: string;
  schoolLevelLabel: string;
  schoolDevPoints: number | null;
  gradeBreakdown: GradePerformanceRow[];
  topTen: ComputedLearnerRow[];
  subjectByForm: SubjectFormAnalysisRow[];
  mostImproved: MostImprovedLearner | null;
  mostImprovedRunnersUp: MostImprovedLearner[];
  subjectByClassTerm: SubjectClassTermMatrixRow[];
  prevLookup: Map<string, ComputedLearnerRow>;
}

function meanOf(vals: number[]): number | null {
  if (vals.length === 0) return null;
  return vals.reduce((a, b) => a + b, 0) / vals.length;
}

export function computeReleaseMeritReportData(
  school: SchoolData,
  system: CurriculumSystem,
  classNames: string[],
  examNames: string[],
  termLabel?: string,
  prevExamOverride?: string[],
): ReleaseMeritReportData {
  const scopedClasses = classNames.filter(
    (cn) => school.classes[cn] && school.classes[cn].system === system,
  );
  const resolvedClasses = scopedClasses.length > 0 ? scopedClasses : [];
  const levels = system === 'CBC' ? CBC_LEVELS : GRADES_844;

  // Determine previous assessment baseline for deviation & improvement
  const prevExamNames =
    prevExamOverride && prevExamOverride.length > 0
      ? prevExamOverride
      : getPreviousExamNames(school, examNames);
  const prevExamLabel = prevExamNames[0] || '';

  // Determine all exams belonging to this term for the "End of Term" column
  const targetTerm = termLabel || school.exams.find((e) => examNames.includes(e.name))?.term || school.profile.term;
  const termExamsRaw = school.exams
    .filter((e) => !targetTerm || e.term === targetTerm)
    .map((e) => e.name);
  const termExams = termExamsRaw.length > 0 ? termExamsRaw : examNames;

  // Main cohort rows across all scoped classes of this single curriculum system
  const main = computeCohortRows(school, resolvedClasses, examNames);
  const prev = prevExamNames.length
    ? computeCohortRows(school, resolvedClasses, prevExamNames)
    : { rows: [] as ComputedLearnerRow[], subjects: main.subjects, system };
  const eot =
    termExams.join('|') === examNames.join('|')
      ? main
      : computeCohortRows(school, resolvedClasses, termExams);

  const prevLookup = new Map<string, ComputedLearnerRow>();
  prev.rows.forEach((pr) => {
    prevLookup.set(`${pr.className}|${pr.student.adm}`, pr);
    prevLookup.set(pr.student.adm, pr);
  });

  const scoredRows = main.rows.filter((r) => r.overall !== null);
  const incompleteStudents = main.rows.filter(
    (r) => r.recorded > 0 && r.expectedSubjects >= 2 && r.recorded < r.expectedSubjects,
  ).length;

  const schoolMeanMarks = meanOf(scoredRows.map((r) => r.overall || 0));
  const schoolMeanPoints = meanOf(scoredRows.map((r) => r.meanPoints));
  const schoolLevelCode =
    schoolMeanPoints === null ? '—' : computeLevelFromMeanPoints(schoolMeanPoints, system);
  const schoolLevelLabel = performanceBandLabel(schoolMeanPoints, system);

  const prevScoredAll = prev.rows.filter((r) => r.overall !== null);
  const prevSchoolMeanPts = meanOf(prevScoredAll.map((r) => r.meanPoints));
  const schoolDevPoints =
    schoolMeanPoints !== null && prevSchoolMeanPts !== null
      ? schoolMeanPoints - prevSchoolMeanPts
      : null;

  // Form labels (distinct grade/form groups sorted numerically)
  const formMap = new Map<string, ComputedLearnerRow[]>();
  main.rows.forEach((r) => {
    const fLabel = cohortName(r.className);
    if (!formMap.has(fLabel)) formMap.set(fLabel, []);
    formMap.get(fLabel)!.push(r);
  });
  const formLabels = Array.from(formMap.keys()).sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }),
  );

  // Build Grade Performance breakdown (every form + stream + total school row)
  const buildGradeRow = (
    label: string,
    groupRows: ComputedLearnerRow[],
    gradeTag: string,
    isTotal = false,
  ): GradePerformanceRow => {
    const counts: Record<string, number> = {};
    levels.forEach((lv) => {
      counts[lv] = 0;
    });
    let xCount = 0;
    const yCount = 0;
    const gScored = groupRows.filter((r) => r.overall !== null);
    groupRows.forEach((r) => {
      if (r.overall === null) {
        xCount += 1;
        return;
      }
      counts[r.grade] = (counts[r.grade] || 0) + 1;
    });
    const mMarks = meanOf(gScored.map((r) => r.overall || 0));
    const mPts = meanOf(gScored.map((r) => r.meanPoints));
    const prevPtsVals = groupRows
      .map((r) => {
        const pr = prevLookup.get(`${r.className}|${r.student.adm}`) || prevLookup.get(r.student.adm);
        return pr && pr.overall !== null ? pr.meanPoints : null;
      })
      .filter((v): v is number => v !== null);
    const prevMeanPts = meanOf(prevPtsVals);
    return {
      label,
      isTotal,
      gradeTag,
      counts,
      xCount,
      yCount,
      entries: groupRows.length,
      scored: gScored.length,
      meanMarks: mMarks,
      meanPoints: mPts,
      prevMeanPoints: prevMeanPts,
      devPoints: mPts !== null && prevMeanPts !== null ? mPts - prevMeanPts : null,
      levelCode: mPts === null ? '—' : computeLevelFromMeanPoints(mPts, system),
      levelLabel: performanceBandLabel(mPts, system),
    };
  };

  // Show every stream/class row plus a School Total row (sorted by Mean Points desc)
  const byClassMap = new Map<string, ComputedLearnerRow[]>();
  resolvedClasses.forEach((cn) => byClassMap.set(cn, []));
  main.rows.forEach((r) => {
    if (!byClassMap.has(r.className)) byClassMap.set(r.className, []);
    byClassMap.get(r.className)!.push(r);
  });

  const formSummaryRows = formLabels
    .map((fLabel) => buildGradeRow(fLabel, formMap.get(fLabel) || [], fLabel))
    .sort((a, b) => (b.meanPoints ?? -1) - (a.meanPoints ?? -1));
  const totalSchoolRow = buildGradeRow(
    `SCHOOL TOTAL (${systemLabel(system)})`,
    main.rows,
    'ALL',
    true,
  );
  const gradeBreakdown = [...formSummaryRows, totalSchoolRow];

  // Top Ten Students (already sorted complete-first, points desc, total desc)
  const topTen = main.rows.filter((r) => r.overall !== null).slice(0, 10);

  // Helper to compute subject stats for a subset of rows
  const subStats = (sub: string, groupRows: ComputedLearnerRow[]) => {
    const vals: number[] = [];
    let totalPts = 0;
    groupRows.forEach((r) => {
      const pct = r.subjectMarks.find((m) => m.sub === sub)?.pct ?? null;
      if (pct === null) return;
      vals.push(pct);
      totalPts += computeGradePoints(Math.round(pct), system, school.gradingScale);
    });
    const mMarks = meanOf(vals);
    const mPts = vals.length > 0 ? totalPts / vals.length : null;
    return {
      entries: vals.length,
      meanMarks: mMarks,
      meanPoints: mPts,
      levelCode: mPts === null ? '—' : computeLevelFromMeanPoints(mPts, system),
    };
  };

  // Subject Analysis Across All Forms
  const subjectByForm: SubjectFormAnalysisRow[] = main.subjects
    .map((sub) => {
      const byForm: SubjectFormAnalysisRow['byForm'] = {};
      formLabels.forEach((fLabel) => {
        byForm[fLabel] = subStats(sub, formMap.get(fLabel) || []);
      });
      const schoolStat = subStats(sub, main.rows);
      const prevStat = subStats(sub, prev.rows);
      return {
        sub,
        byForm,
        schoolEntries: schoolStat.entries,
        schoolMeanMarks: schoolStat.meanMarks,
        schoolMeanPoints: schoolStat.meanPoints,
        schoolLevelCode: schoolStat.levelCode,
        devPoints:
          schoolStat.meanPoints !== null && prevStat.meanPoints !== null
            ? schoolStat.meanPoints - prevStat.meanPoints
            : null,
      };
    })
    .sort((a, b) => (b.schoolMeanPoints ?? -1) - (a.schoolMeanPoints ?? -1));

  // Subject Analysis Table: All Classes + End of Term
  const eotBySubMap = new Map<string, ReturnType<typeof subStats>>();
  main.subjects.forEach((sub) => {
    eotBySubMap.set(sub, subStats(sub, eot.rows));
  });

  const subjectByClassTerm: SubjectClassTermMatrixRow[] = main.subjects
    .map((sub) => {
      const byClass: SubjectClassTermMatrixRow['byClass'] = {};
      resolvedClasses.forEach((cn) => {
        byClass[cn] = subStats(sub, byClassMap.get(cn) || []);
      });
      const eotStat = eotBySubMap.get(sub) || {
        entries: 0,
        meanMarks: null,
        meanPoints: null,
        levelCode: '—',
      };
      const prevStat = subStats(sub, prev.rows);
      return {
        sub,
        byClass,
        endOfTermEntries: eotStat.entries,
        endOfTermMeanMarks: eotStat.meanMarks,
        endOfTermMeanPoints: eotStat.meanPoints,
        endOfTermLevelCode: eotStat.levelCode,
        endOfTermDevPoints:
          eotStat.meanPoints !== null && prevStat.meanPoints !== null
            ? eotStat.meanPoints - prevStat.meanPoints
            : null,
      };
    })
    .sort((a, b) => (b.endOfTermMeanPoints ?? -1) - (a.endOfTermMeanPoints ?? -1));

  // Most Improving Student with Marks Per Paper
  const buildImprovedEntry = (
    row: ComputedLearnerRow,
    prevRow: ComputedLearnerRow | null,
    labelPrev: string,
  ): MostImprovedLearner => {
    const papers: MostImprovedPaperRow[] = row.subjectMarks
      .filter((m) => m.pct !== null || prevRow?.subjectMarks.find((pm) => pm.sub === m.sub)?.pct !== null)
      .map((m) => {
        const pm = prevRow?.subjectMarks.find((x) => x.sub === m.sub);
        const prevPct = pm?.pct ?? null;
        const currPct = m.pct;
        const prevPts =
          prevPct === null ? null : computeGradePoints(Math.round(prevPct), system, school.gradingScale);
        const currPts =
          currPct === null ? null : computeGradePoints(Math.round(currPct), system, school.gradingScale);
        return {
          sub: m.sub,
          prevPct,
          prevGrade:
            prevPct === null ? '—' : computeGrade(Math.round(prevPct), system, school.gradingScale),
          currPct,
          currGrade:
            currPct === null ? '—' : computeGrade(Math.round(currPct), system, school.gradingScale),
          pctChange: currPct !== null && prevPct !== null ? currPct - prevPct : null,
          ptsChange: currPts !== null && prevPts !== null ? currPts - prevPts : null,
        };
      });
    const prevMeanPts = prevRow && prevRow.overall !== null ? prevRow.meanPoints : null;
    const ptsGain = prevMeanPts !== null ? row.meanPoints - prevMeanPts : null;
    const marksGain =
      prevRow && prevRow.overall !== null && row.overall !== null ? row.overall - prevRow.overall : null;
    return {
      row,
      prevRow,
      prevExamLabel: labelPrev,
      currMeanPts: row.meanPoints,
      prevMeanPts,
      ptsGain,
      marksGain,
      papers,
    };
  };

  let improvementCandidates: MostImprovedLearner[] = [];
  if (prev.rows.length > 0) {
    improvementCandidates = scoredRows
      .map((r) => {
        const pr = prevLookup.get(`${r.className}|${r.student.adm}`) || prevLookup.get(r.student.adm) || null;
        if (!pr || pr.overall === null) return null;
        return buildImprovedEntry(r, pr, prevExamLabel);
      })
      .filter((x): x is MostImprovedLearner => x !== null)
      .sort((a, b) => {
        if ((b.ptsGain ?? -99) !== (a.ptsGain ?? -99)) return (b.ptsGain ?? -99) - (a.ptsGain ?? -99);
        return (b.marksGain ?? -99) - (a.marksGain ?? -99);
      });
  } else if (school.exams.length >= 2) {
    // Fallback: compare earliest vs latest exam on the student record itself
    const earliestExam = school.exams[0].name;
    const latestExam = examNames[examNames.length - 1];
    if (earliestExam !== latestExam) {
      const earlyComp = computeCohortRows(school, resolvedClasses, [earliestExam]);
      const earlyMap = new Map(earlyComp.rows.map((er) => [`${er.className}|${er.student.adm}`, er]));
      improvementCandidates = scoredRows
        .map((r) => {
          const er = earlyMap.get(`${r.className}|${r.student.adm}`) || null;
          if (!er || er.overall === null) return null;
          return buildImprovedEntry(r, er, earliestExam);
        })
        .filter((x): x is MostImprovedLearner => x !== null)
        .sort((a, b) => {
          if ((b.ptsGain ?? -99) !== (a.ptsGain ?? -99)) return (b.ptsGain ?? -99) - (a.ptsGain ?? -99);
          return (b.marksGain ?? -99) - (a.marksGain ?? -99);
        });
    }
  }

  const mostImproved =
    improvementCandidates.length > 0
      ? improvementCandidates[0]
      : topTen[0]
        ? buildImprovedEntry(topTen[0], null, prevExamLabel)
        : null;
  const mostImprovedRunnersUp = improvementCandidates.slice(1, 4);

  return {
    system,
    classNames: resolvedClasses,
    formLabels,
    subjects: main.subjects,
    examNames,
    termExams,
    prevExamLabel: mostImproved?.prevExamLabel || prevExamLabel,
    rows: main.rows,
    prevRows: prev.rows,
    totalStudents: main.rows.length,
    scoredStudents: scoredRows.length,
    incompleteStudents,
    schoolMeanMarks,
    schoolMeanPoints,
    schoolLevelCode,
    schoolLevelLabel,
    schoolDevPoints,
    gradeBreakdown,
    topTen,
    subjectByForm,
    mostImproved,
    mostImprovedRunnersUp,
    subjectByClassTerm,
    prevLookup,
  };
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

export function downloadReleaseMeritCsv(
  school: SchoolData,
  classNames: string[],
  examNames: string[],
  modeLabel: string,
  termLabel?: string,
): void {
  const allTargetClasses =
    classNames.length > 0 ? classNames : Object.keys(school.classes || {});
  const systems: CurriculumSystem[] = ['CBC', '844'];
  const csvRows: Array<Array<string | number>> = [
    [`${school.profile.name || school.name} — RELEASE MERIT REPORT`],
    [`Assessment: ${modeLabel}`, `Term: ${termLabel || school.profile.term}`, `Date: ${new Date().toLocaleDateString()}`],
    [],
  ];

  let exportedAny = false;
  systems.forEach((sys) => {
    const sysClasses = allTargetClasses.filter((cn) => school.classes[cn]?.system === sys);
    if (sysClasses.length === 0) return;
    exportedAny = true;
    const data = computeReleaseMeritReportData(school, sys, sysClasses, examNames, termLabel);
    const isCbc = sys === 'CBC';
    const levels = isCbc ? CBC_LEVELS : GRADES_844;

    csvRows.push([`=== ${systemLabel(sys)} RELEASE MERIT REPORT ===`]);
    csvRows.push([
      'School Mean Marks (%)',
      data.schoolMeanMarks === null ? '' : Number(data.schoolMeanMarks.toFixed(2)),
      'School Mean Points',
      data.schoolMeanPoints === null ? '' : Number(data.schoolMeanPoints.toFixed(4)),
      'Performance Level / Grade',
      `${data.schoolLevelCode} (${data.schoolLevelLabel})`,
      'Total Students',
      data.totalStudents,
      'Scored',
      data.scoredStudents,
      'Incomplete',
      data.incompleteStudents,
    ]);
    csvRows.push([]);

    // 1. Grade Breakdown
    csvRows.push(['1. ALL GRADE / FORM PERFORMANCE']);
    csvRows.push([
      'FORM / GRADE',
      ...levels,
      'X',
      'Y',
      'ENTRIES',
      'MEAN MARKS',
      'MEAN POINTS',
      'DEV',
      isCbc ? 'PERFORMANCE LEVEL' : 'GRADE',
    ]);
    data.gradeBreakdown.forEach((gr) => {
      csvRows.push([
        gr.label,
        ...levels.map((lv) => gr.counts[lv] ?? 0),
        gr.xCount,
        gr.yCount,
        gr.entries,
        gr.meanMarks === null ? '' : Number(gr.meanMarks.toFixed(2)),
        gr.meanPoints === null ? '' : Number(gr.meanPoints.toFixed(4)),
        gr.devPoints === null ? '' : Number(gr.devPoints.toFixed(4)),
        `${gr.levelCode} · ${gr.levelLabel}`,
      ]);
    });
    csvRows.push([]);

    // 2. Top Ten Students
    csvRows.push(['2. TOP TEN STUDENTS']);
    csvRows.push([
      'POS',
      'ADMNO',
      'NAME',
      'CLASS',
      ...(isCbc ? ['PATHWAY'] : []),
      ...data.subjects.map((s) => `${s} (%)`),
      'SBJ',
      'TT MKS',
      'MN MKS',
      isCbc ? 'PL' : 'GRD',
      'TT PTS',
      'MN PTS',
      'DEV',
    ]);
    data.topTen.forEach((r) => {
      const pr =
        data.prevLookup.get(`${r.className}|${r.student.adm}`) || data.prevLookup.get(r.student.adm);
      const dev =
        r.overall !== null && pr && pr.overall !== null
          ? Number((r.meanPoints - pr.meanPoints).toFixed(4))
          : '';
      csvRows.push([
        r.overallPos,
        r.student.adm,
        r.student.name,
        r.className,
        ...(isCbc ? [r.pathway] : []),
        ...r.subjectMarks.map((m) => (m.pct === null ? '' : m.pct)),
        r.recorded,
        r.total,
        r.overall ?? '',
        r.grade,
        r.points,
        Number(r.meanPoints.toFixed(4)),
        dev,
      ]);
    });
    csvRows.push([]);

    // 3. Subject Analysis Across All Forms
    csvRows.push(['3. SUBJECT ANALYSIS ACROSS ALL FORMS']);
    csvRows.push([
      'SUBJECT',
      'CODE',
      ...data.formLabels.map((fl) => `${fl} (Mean% / Pts)`),
      'SCHOOL ENTRIES',
      'SCHOOL MEAN %',
      'SCHOOL MEAN PTS',
      isCbc ? 'PL' : 'GRD',
      'DEV',
    ]);
    data.subjectByForm.forEach((sr) => {
      csvRows.push([
        sr.sub,
        subjectCode(sr.sub),
        ...data.formLabels.map((fl) => {
          const c = sr.byForm[fl];
          if (!c || c.entries === 0) return '';
          return `${formatNumTrim(c.meanMarks, 1)}% / ${formatPoints(c.meanPoints, 2)} (${c.levelCode}, n=${c.entries})`;
        }),
        sr.schoolEntries,
        sr.schoolMeanMarks === null ? '' : Number(sr.schoolMeanMarks.toFixed(2)),
        sr.schoolMeanPoints === null ? '' : Number(sr.schoolMeanPoints.toFixed(4)),
        sr.schoolLevelCode,
        sr.devPoints === null ? '' : Number(sr.devPoints.toFixed(4)),
      ]);
    });
    csvRows.push([]);

    // 4. Most Improving Student (Marks Per Paper)
    csvRows.push(['4. MOST IMPROVING STUDENT — MARKS PER PAPER']);
    if (data.mostImproved) {
      const mi = data.mostImproved;
      csvRows.push([
        'Student',
        mi.row.student.name,
        'ADM',
        mi.row.student.adm,
        'Class',
        mi.row.className,
        'Baseline Exam',
        mi.prevExamLabel || 'None',
        'Pts Gain',
        mi.ptsGain === null ? '' : Number(mi.ptsGain.toFixed(4)),
        'Marks Gain %',
        mi.marksGain === null ? '' : Number(mi.marksGain.toFixed(2)),
      ]);
      csvRows.push([
        'SUBJECT',
        'CODE',
        'PREV MARK (%)',
        isCbc ? 'PREV PL' : 'PREV GRD',
        'CURR MARK (%)',
        isCbc ? 'CURR PL' : 'CURR GRD',
        'MARK CHANGE (%)',
        'PTS CHANGE',
      ]);
      mi.papers.forEach((p) => {
        csvRows.push([
          p.sub,
          subjectCode(p.sub),
          p.prevPct ?? '',
          p.prevGrade,
          p.currPct ?? '',
          p.currGrade,
          p.pctChange === null ? '' : Number(p.pctChange.toFixed(1)),
          p.ptsChange ?? '',
        ]);
      });
    }
    csvRows.push([]);

    // 5. Subject Analysis by Class & End of Term
    csvRows.push([`5. SUBJECT ANALYSIS BY CLASS & END OF TERM (${data.termExams.join(', ')})`]);
    csvRows.push([
      'SUBJECT',
      ...data.classNames.flatMap((cn) => [`${cn} ENT`, `${cn} MEAN %`, `${cn} MN PTS`]),
      'EOT ENT',
      'EOT MEAN %',
      'EOT MN PTS',
      isCbc ? 'EOT PL' : 'EOT GRD',
      'EOT DEV',
    ]);
    data.subjectByClassTerm.forEach((sr) => {
      csvRows.push([
        sr.sub,
        ...data.classNames.flatMap((cn) => {
          const c = sr.byClass[cn];
          return [
            c?.entries ?? 0,
            c?.meanMarks === null || c?.meanMarks === undefined ? '' : Number(c.meanMarks.toFixed(1)),
            c?.meanPoints === null || c?.meanPoints === undefined ? '' : Number(c.meanPoints.toFixed(2)),
          ];
        }),
        sr.endOfTermEntries,
        sr.endOfTermMeanMarks === null ? '' : Number(sr.endOfTermMeanMarks.toFixed(2)),
        sr.endOfTermMeanPoints === null ? '' : Number(sr.endOfTermMeanPoints.toFixed(4)),
        sr.endOfTermLevelCode,
        sr.endOfTermDevPoints === null ? '' : Number(sr.endOfTermDevPoints.toFixed(4)),
      ]);
    });
    csvRows.push([]);

    // 6. Enhanced Official Merit List
    csvRows.push(['6. ENHANCED RELEASE MERIT LIST']);
    csvRows.push([
      'ADMNO',
      'NAME',
      'STR',
      ...(isCbc ? ['PATHWAY'] : []),
      ...data.subjects.map((s) => `${s} (%)`),
      'SBJ',
      'TT MKS',
      'MN MKS',
      isCbc ? 'PL' : 'GRD',
      'TT PTS',
      'MN PTS',
      'PREV PTS',
      'DEV',
      'STR POS',
      'OVR POS',
      ...(isCbc ? ['PTH POS', 'STR PTH POS'] : []),
      'REMARK',
      'STATUS',
    ]);
    data.rows.forEach((r) => {
      const pr =
        data.prevLookup.get(`${r.className}|${r.student.adm}`) || data.prevLookup.get(r.student.adm);
      const prevPts = pr && pr.overall !== null ? pr.meanPoints : null;
      const dev =
        r.overall !== null && prevPts !== null ? Number((r.meanPoints - prevPts).toFixed(4)) : '';
      const isInc = r.recorded > 0 && r.expectedSubjects >= 2 && r.recorded < r.expectedSubjects;
      csvRows.push([
        r.student.adm,
        r.student.name,
        r.streamName,
        ...(isCbc ? [r.pathway] : []),
        ...r.subjectMarks.map((m) => (m.pct === null ? '' : m.pct)),
        r.recorded,
        r.recorded === 0 ? '' : r.total,
        r.overall ?? '',
        r.grade,
        r.recorded === 0 ? '' : r.points,
        r.recorded === 0 ? '' : Number(r.meanPoints.toFixed(4)),
        prevPts === null ? '' : Number(prevPts.toFixed(4)),
        dev,
        r.streamPos,
        r.overallPos,
        ...(isCbc ? [r.pathwayPos, r.streamPathwayPos] : []),
        performanceBandLabel(r.recorded === 0 ? null : r.meanPoints, sys),
        r.recorded === 0 ? 'Absent' : isInc ? `Inc (${r.recorded}/${r.expectedSubjects})` : 'Complete',
      ]);
    });
    csvRows.push([]);
  });

  if (exportedAny) {
    const safeMode = modeLabel.replace(/[^a-zA-Z0-9_-]/g, '_');
    downloadCsv(`${school.code}_Release_Merit_Report_${safeMode}.csv`, csvRows);
  }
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

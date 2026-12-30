import React from 'react';
import {
  automaticRemark,
  CBC_LEVELS,
  computeGrade,
  computeGradePoints,
  computeLearnerExamAverage,
  computeLearnerFeeBalance,
  computeLevelFromMeanPoints,
  computeReleaseMeritReportData,
  ComputedLearnerRow,
  formatNumTrim,
  formatPoints,
  getClassTeacherName,
  getSubjectTeacherNames,
  GRADES_844,
  gradingBandKey,
  performanceBandLabel,
  ReleaseMeritReportData,
  subjectCode,
  subjectComment,
  systemLabel,
} from '../lib/grading';
import {
  CurriculumSystem,
  FeePayment,
  PayrollRecord,
  SchemeEntry,
  SchoolData,
} from '../types/kirwa';

function DocHeader({
  school,
  title,
  subtitle,
}: {
  school: SchoolData;
  title: string;
  subtitle: string;
}) {
  return (
    <div className="mb-4 border-b-2 border-[#0F1F33] pb-3 text-center">
      {school.profile.logo && (
        <img
          src={school.profile.logo}
          alt={`${school.profile.name} logo`}
          className="mx-auto mb-2 h-14 w-14 object-contain"
        />
      )}
      <h1 className="text-xl font-bold uppercase tracking-wide text-[#0F1F33]">
        {school.profile.name || school.name}
      </h1>
      {school.profile.motto && (
        <p className="text-xs italic text-slate-600">{school.profile.motto}</p>
      )}
      <p className="mt-0.5 text-xs text-slate-600">
        {[school.profile.email, school.profile.phone, school.profile.county]
          .filter(Boolean)
          .join(' · ')}
      </p>
      <h2 className="mt-2 text-sm font-bold uppercase tracking-wider text-[#0F627A]">{title}</h2>
      <p className="text-xs text-slate-700">{subtitle}</p>
    </div>
  );
}

function formatDev(val: number | null | undefined): { text: string; cls: string } {
  if (typeof val !== 'number' || !Number.isFinite(val)) {
    return { text: '—', cls: 'text-slate-400' };
  }
  if (val > 0) return { text: `+${val}%`, cls: 'text-emerald-700 font-semibold' };
  if (val < 0) return { text: `${val}%`, cls: 'text-red-700 font-semibold' };
  return { text: '0%', cls: 'text-slate-600' };
}

interface ReportTheme {
  id: 'high' | 'mid' | 'support';
  label: string;
  primary: string;
  soft: string;
  softBorder: string;
  outerBorder: string;
  headerText: string;
  badgeText: string;
  barHex: string;
}

function getReportPerformanceTheme(
  overall: number | null,
  grade: string,
  system: CurriculumSystem,
): ReportTheme {
  const g = (grade || '').toUpperCase();
  const isHigh =
    system === 'CBC'
      ? g.startsWith('EE') || (overall !== null && overall >= 75)
      : overall !== null && overall >= 75;
  const isMid =
    system === 'CBC'
      ? g.startsWith('ME') || (overall !== null && overall >= 50 && overall < 75)
      : overall !== null && overall >= 50 && overall < 75;

  if (isHigh) {
    return {
      id: 'high',
      label: 'Top Performance · Green Band',
      primary: '#0F6B46',
      soft: '#EEF8F3',
      softBorder: '#9AD4BA',
      outerBorder: '#0F6B46',
      headerText: '#FFFFFF',
      badgeText: '#0A4E33',
      barHex: '#0F6B46',
    };
  }
  if (isMid || overall === null) {
    return {
      id: 'mid',
      label: overall === null ? 'Awaiting Marks · Yellow Band' : 'Steady Progress · Yellow Band',
      primary: '#FACC15',
      soft: '#FEFCE8',
      softBorder: '#FDE047',
      outerBorder: '#CA8A04',
      headerText: '#1E293B',
      badgeText: '#854D0E',
      barHex: '#EAB308',
    };
  }
  return {
    id: 'support',
    label: 'Needs Support · Gray Band',
    primary: '#4B5563',
    soft: '#F3F4F6',
    softBorder: '#D1D5DB',
    outerBorder: '#6B7280',
    headerText: '#FFFFFF',
    badgeText: '#374151',
    barHex: '#6B7280',
  };
}

function buildSmoothWavePath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const cx = ((p0.x + p1.x) / 2).toFixed(1);
    d += ` C ${cx} ${p0.y.toFixed(1)}, ${cx} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  return d;
}

function scoreBandHex(pct: number | null): string {
  if (pct === null) return '#CBD5E1';
  if (pct >= 75) return '#0F6B46';
  if (pct >= 50) return '#EAB308';
  return '#6B7280';
}

export function LearnerReportDocument({
  school,
  row,
  classTotal,
  cohortPos,
  cohortTotal,
  classMean,
  subjectBenchmarks,
  prevSubjectMap,
  prevOverall,
  modeLabel,
  examNames,
  showFees = true,
  closingDate,
  openingDate,
}: {
  school: SchoolData;
  row: ComputedLearnerRow;
  classTotal: number;
  cohortPos?: number | string;
  cohortTotal?: number;
  classMean?: number;
  subjectBenchmarks?: Record<string, { mean: number | null; count: number; ranks: Record<string, number> }>;
  prevSubjectMap?: Record<string, number | null>;
  prevOverall?: number | null;
  modeLabel: string;
  examNames: string[];
  showFees?: boolean;
  closingDate?: string;
  openingDate?: string;
}) {
  const attendance = school.attendance.filter((a) => a.adm === row.student.adm);
  const present = attendance.filter((a) => a.status === 'Present' || a.status === 'Late').length;
  const disciplineCount = school.discipline.filter((d) => d.adm === row.student.adm).length;
  const competencies = school.competencies
    .filter((c) => c.adm === row.student.adm)
    .slice(-4);
  const fee = computeLearnerFeeBalance(school, row.student.adm, row.className);
  const subjectsList = row.subjectMarks.map((m) => m.sub);

  // Build historical trend points across school's registered exams
  const trendPoints = school.exams
    .map((ex) => ({
      name: ex.name.length > 10 ? ex.name.slice(0, 10) : ex.name,
      score: computeLearnerExamAverage(row.student, ex.name, subjectsList),
    }))
    .filter((pt): pt is { name: string; score: number } => pt.score !== null)
    .slice(-6);

  const overallDev =
    row.overall !== null && typeof prevOverall === 'number' ? row.overall - prevOverall : null;
  const devBadge = formatDev(overallDev);
  const classDevBadge =
    row.overall !== null && typeof classMean === 'number' && classMean > 0
      ? formatDev(row.overall - Math.round(classMean))
      : { text: '—', cls: 'text-slate-400' };
  const bandKey = gradingBandKey(row.system, school.gradingScale);
  const refCode = `KA-${school.code.replace(/[^A-Z0-9]/gi, '').slice(0, 6)}-${row.student.adm.replace(/[^A-Z0-9]/gi, '').slice(0, 6)}-${new Date().getFullYear()}`;
  const theme = getReportPerformanceTheme(row.overall, row.grade, row.system);

  return (
    <article
      className="print-sheet print-page-break mb-6 overflow-hidden rounded-xl border-2 bg-white text-slate-900"
      style={{ borderColor: theme.outerBorder }}
    >
      {/* Performance-Tinted Top Ribbon */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 px-6 py-2 text-[11px] font-semibold tracking-wide"
        style={{ backgroundColor: theme.primary, color: theme.headerText }}
      >
        <span>OFFICIAL LEARNER ACADEMIC REPORT FORM</span>
        <span>{theme.label}</span>
      </div>

      <div className="p-6">
        {/* Report Header */}
        <div
          className="mb-4 border-b-2 pb-3 text-center"
          style={{ borderColor: theme.outerBorder }}
        >
          {school.profile.logo && (
            <img
              src={school.profile.logo}
              alt={`${school.profile.name} logo`}
              className="mx-auto mb-2 h-14 w-14 object-contain"
            />
          )}
          <h1 className="text-xl font-bold uppercase tracking-wide text-[#0F1F33]">
            {school.profile.name || school.name}
          </h1>
          {school.profile.motto && (
            <p className="text-xs italic text-slate-600">{school.profile.motto}</p>
          )}
          <p className="mt-0.5 text-xs text-slate-600">
            {[school.profile.email, school.profile.phone, school.profile.county]
              .filter(Boolean)
              .join(' · ')}
          </p>
          <p
            className="mt-2 text-xs font-bold uppercase tracking-wider"
            style={{ color: theme.badgeText }}
          >
            {row.className} · {systemLabel(row.system)} · {modeLabel}
          </p>
        </div>

        {/* Learner Profile Grid */}
        <div
          className="mb-3 grid grid-cols-2 gap-x-5 gap-y-1.5 rounded-lg border p-3 text-xs sm:grid-cols-3"
          style={{ backgroundColor: theme.soft, borderColor: theme.softBorder }}
        >
          <div>
            <span className="text-slate-600">Learner:</span>{' '}
            <strong className="font-semibold text-[#0F1F33]">{row.student.name}</strong>
          </div>
          <div>
            <span className="text-slate-600">Admission No:</span>{' '}
            <strong className="font-mono tabular-nums">{row.student.adm}</strong>
          </div>
          <div>
            <span className="text-slate-600">Class / Stream:</span> <strong>{row.className}</strong>
          </div>
          <div>
            <span className="text-slate-600">Assessment No:</span>{' '}
            <strong className="font-mono">{row.student.assessmentNumber || '—'}</strong>
          </div>
          <div>
            <span className="text-slate-600">Pathway:</span>{' '}
            <strong>
              {row.system === 'CBC'
                ? row.student.pathway || school.classes[row.className]?.pathway || '—'
                : '8-4-4 Track'}
            </strong>
          </div>
          <div>
            <span className="text-slate-600">Attendance:</span>{' '}
            <strong className="tabular-nums">
              {attendance.length ? `${present}/${attendance.length} days` : 'Not logged'}
            </strong>
          </div>
        </div>

        {/* KPI Summary Strip */}
        <div className="mb-3 grid grid-cols-3 gap-2 text-center text-xs sm:grid-cols-6">
          <div className="rounded-lg border p-2" style={{ borderColor: theme.softBorder }}>
            <p className="text-[10px] uppercase tracking-wide text-slate-500">Total Marks</p>
            <p className="font-mono text-sm font-bold tabular-nums">
              {row.total}/{row.possible}
            </p>
          </div>
          <div className="rounded-lg border p-2" style={{ borderColor: theme.softBorder }}>
            <p className="text-[10px] uppercase tracking-wide text-slate-500">Mean Score</p>
            <p
              className="font-mono text-sm font-bold tabular-nums"
              style={{ color: theme.badgeText }}
            >
              {row.overall === null ? '—' : `${row.overall}%`}
            </p>
          </div>
          <div
            className="rounded-lg border p-2"
            style={{
              backgroundColor: theme.primary,
              borderColor: theme.outerBorder,
              color: theme.headerText,
            }}
          >
            <p className="text-[10px] uppercase tracking-wide opacity-85">
              {row.system === 'CBC' ? 'Level' : 'Mean Grade'}
            </p>
            <p className="text-sm font-bold">{row.grade}</p>
          </div>
          <div className="rounded-lg border p-2" style={{ borderColor: theme.softBorder }}>
            <p className="text-[10px] uppercase tracking-wide text-slate-500">Points / Dev</p>
            <p className="font-mono text-sm font-bold tabular-nums">
              {row.points}{' '}
              <span className={`text-[11px] ${devBadge.cls}`}>{devBadge.text}</span>
            </p>
          </div>
          <div className="rounded-lg border p-2" style={{ borderColor: theme.softBorder }}>
            <p className="text-[10px] uppercase tracking-wide text-slate-500">Stream Pos</p>
            <p className="font-mono text-sm font-bold tabular-nums">
              {row.position}/{classTotal}
            </p>
          </div>
          <div className="rounded-lg border p-2" style={{ borderColor: theme.softBorder }}>
            <p className="text-[10px] uppercase tracking-wide text-slate-500">Overall Pos</p>
            <p className="font-mono text-sm font-bold tabular-nums">
              {cohortPos !== undefined && cohortTotal ? `${cohortPos}/${cohortTotal}` : `${row.position}/${classTotal}`}
            </p>
          </div>
        </div>

        {/* Subject Performance Table with Class Mean, Rank, Deviation, and Visual Bar */}
        <table className="mb-3 w-full border-collapse text-[11px]">
          <thead>
            <tr style={{ backgroundColor: theme.primary, color: theme.headerText }}>
              <th className="border px-2 py-1.5 text-left" style={{ borderColor: theme.outerBorder }}>
                Learning Area / Subject
              </th>
              <th className="border px-2 py-1.5 text-right" style={{ borderColor: theme.outerBorder }}>
                Mark
              </th>
              <th className="border px-2 py-1.5 text-right" style={{ borderColor: theme.outerBorder }}>
                %
              </th>
              <th className="border px-2 py-1.5 text-left w-24" style={{ borderColor: theme.outerBorder }}>
                Performance
              </th>
              <th className="border px-2 py-1.5 text-center" style={{ borderColor: theme.outerBorder }}>
                {row.system === 'CBC' ? 'Level' : 'Grade'}
              </th>
              <th className="border px-1.5 py-1.5 text-right" style={{ borderColor: theme.outerBorder }}>
                Avg
              </th>
              <th className="border px-1.5 py-1.5 text-center" style={{ borderColor: theme.outerBorder }}>
                Rank
              </th>
              <th className="border px-1.5 py-1.5 text-right" style={{ borderColor: theme.outerBorder }}>
                Dev
              </th>
              <th className="border px-2 py-1.5 text-left" style={{ borderColor: theme.outerBorder }}>
                Subject Remark
              </th>
            </tr>
          </thead>
          <tbody>
            {row.subjectMarks.map((m, idx) => {
              const bench = subjectBenchmarks?.[m.sub];
              const subRank = bench?.ranks?.[row.student.adm];
              const prevPct = prevSubjectMap?.[m.sub];
              const subDev =
                m.pct !== null && typeof prevPct === 'number'
                  ? formatDev(m.pct - prevPct)
                  : { text: '—', cls: 'text-slate-400' };
              const barWidth = m.pct === null ? 0 : Math.max(0, Math.min(100, m.pct));
              const barHex = scoreBandHex(m.pct);

              return (
                <tr
                  key={m.sub}
                  style={idx % 2 === 1 ? { backgroundColor: theme.soft } : undefined}
                >
                  <td className="border border-slate-300 px-2 py-1.5 font-medium">{m.sub}</td>
                  <td className="border border-slate-300 px-2 py-1.5 text-right font-mono tabular-nums">
                    {m.pct === null ? '—' : `${m.raw}/${m.out}`}
                  </td>
                  <td className="border border-slate-300 px-2 py-1.5 text-right font-mono font-semibold tabular-nums">
                    {m.pct === null ? '—' : `${m.pct}%`}
                  </td>
                  <td className="border border-slate-300 px-2 py-1.5">
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${barWidth}%`, backgroundColor: barHex }}
                      />
                    </div>
                  </td>
                  <td className="border border-slate-300 px-2 py-1.5 text-center font-bold">
                    {m.pct === null ? '—' : computeGrade(m.pct, row.system, school.gradingScale)}
                  </td>
                  <td className="border border-slate-300 px-1.5 py-1.5 text-right font-mono text-slate-600 tabular-nums">
                    {bench?.mean === null || bench?.mean === undefined ? '—' : `${bench.mean}%`}
                  </td>
                  <td className="border border-slate-300 px-1.5 py-1.5 text-center font-mono text-slate-600 tabular-nums">
                    {subRank && bench?.count ? `${subRank}/${bench.count}` : '—'}
                  </td>
                  <td className={`border border-slate-300 px-1.5 py-1.5 text-right font-mono tabular-nums ${subDev.cls}`}>
                    {subDev.text}
                  </td>
                  <td className="border border-slate-300 px-2 py-1.5 text-slate-700">
                    {subjectComment(m.pct)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>

        {/* All-Subjects Wave Line Overview */}
        {(() => {
          const scoredSubs = row.subjectMarks.filter(
            (m): m is typeof m & { pct: number } => m.pct !== null,
          );
          if (scoredSubs.length < 2) return null;
          const svgW = 620;
          const svgH = 92;
          const padL = 24;
          const padR = 24;
          const topY = 18;
          const botY = 66;
          const plotH = botY - topY;
          const stepX = (svgW - padL - padR) / (scoredSubs.length - 1);
          const pts = scoredSubs.map((m, idx) => ({
            x: padL + idx * stepX,
            y: botY - (Math.max(0, Math.min(100, m.pct)) / 100) * plotH,
            pct: m.pct,
            label: m.sub.length > 8 ? m.sub.slice(0, 7) : m.sub,
          }));
          const linePath = buildSmoothWavePath(pts);
          const areaPath = `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} ${botY} L ${pts[0].x.toFixed(1)} ${botY} Z`;
          const y75 = botY - 0.75 * plotH;
          const y50 = botY - 0.5 * plotH;
          return (
            <div
              className="mb-3 rounded-lg border px-3 py-2"
              style={{ backgroundColor: theme.soft, borderColor: theme.softBorder }}
            >
              <div
                className="mb-1 flex flex-wrap items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-wide"
                style={{ color: theme.badgeText }}
              >
                <span>Subject Performance Wave (All Subjects)</span>
                <span className="font-medium normal-case text-slate-600">
                  <span style={{ color: '#0F6B46' }}>● Green 75%+</span> ·{' '}
                  <span style={{ color: '#A16207' }}>● Yellow 50–74%</span> ·{' '}
                  <span style={{ color: '#4B5563' }}>● Gray &lt;50%</span>
                </span>
              </div>
              <svg
                viewBox={`0 0 ${svgW} ${svgH}`}
                className="h-[88px] w-full"
                aria-label="Subject performance wave line across all subjects"
              >
                <line
                  x1={padL}
                  y1={y75}
                  x2={svgW - padR}
                  y2={y75}
                  stroke="#0F6B46"
                  strokeOpacity="0.28"
                  strokeDasharray="3 3"
                />
                <line
                  x1={padL}
                  y1={y50}
                  x2={svgW - padR}
                  y2={y50}
                  stroke="#CA8A04"
                  strokeOpacity="0.35"
                  strokeDasharray="3 3"
                />
                <line x1={padL} y1={botY} x2={svgW - padR} y2={botY} stroke="#CBD5E1" strokeWidth="1" />
                <path d={areaPath} fill={theme.barHex} fillOpacity="0.16" />
                <path
                  d={linePath}
                  fill="none"
                  stroke={theme.outerBorder}
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {pts.map((pt, idx) => (
                  <g key={`${pt.label}-${idx}`}>
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r="4"
                      fill={scoreBandHex(pt.pct)}
                      stroke="#FFFFFF"
                      strokeWidth="1.5"
                    />
                    <text
                      x={pt.x}
                      y={pt.y - 7}
                      textAnchor="middle"
                      fontSize="8.5"
                      fontWeight="700"
                      fill="#0F1F33"
                    >
                      {pt.pct}%
                    </text>
                    <text
                      x={pt.x}
                      y={82}
                      textAnchor="middle"
                      fontSize="8"
                      fill="#475569"
                    >
                      {pt.label}
                    </text>
                  </g>
                ))}
              </svg>
            </div>
          );
        })()}

        {/* Analytics Row: Trend Chart + Comparison / Fee Summary */}
        <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div
            className="rounded-lg border p-2.5"
            style={{ backgroundColor: theme.soft, borderColor: theme.softBorder }}
          >
            <div
              className="mb-1.5 flex items-center justify-between text-[10px] font-bold uppercase tracking-wide"
              style={{ color: theme.badgeText }}
            >
              <span>Progress Trend Across Exams</span>
              <span className={classDevBadge.cls}>vs Class Mean: {classDevBadge.text}</span>
            </div>
            {trendPoints.length >= 2 ? (
              <svg viewBox="0 0 260 66" className="h-16 w-full" aria-label="Progress trend chart">
                {trendPoints.map((pt, i) => {
                  const slotW = 240 / trendPoints.length;
                  const barW = Math.min(28, slotW - 10);
                  const x = 10 + i * slotW + (slotW - barW) / 2;
                  const h = Math.max(4, Math.round((pt.score / 100) * 38));
                  const y = 46 - h;
                  return (
                    <g key={`${pt.name}-${i}`}>
                      <rect x={x} y={y} width={barW} height={h} rx="2" fill={theme.barHex} />
                      <text
                        x={x + barW / 2}
                        y={y - 2}
                        textAnchor="middle"
                        fontSize="8"
                        fill="#0F1F33"
                        fontWeight="700"
                      >
                        {pt.score}%
                      </text>
                      <text x={x + barW / 2} y="60" textAnchor="middle" fontSize="7" fill="#475569">
                        {pt.name.slice(0, 8)}
                      </text>
                    </g>
                  );
                })}
              </svg>
            ) : (
              <p className="py-3 text-[11px] text-slate-600">
                Multi-exam trend graph appears automatically once 2+ assessments are recorded.
              </p>
            )}
          </div>

          <div
            className="space-y-2 rounded-lg border p-2.5 text-[11px]"
            style={{ backgroundColor: theme.soft, borderColor: theme.softBorder }}
          >
            {showFees && fee.scheduled > 0 && (
              <div>
                <p
                  className="mb-1 text-[10px] font-bold uppercase tracking-wide"
                  style={{ color: theme.badgeText }}
                >
                  Fee Balance Summary
                </p>
                <div className="grid grid-cols-3 gap-2 font-mono tabular-nums">
                  <div>
                    <span className="block font-sans text-[10px] text-slate-600">Billed</span>
                    <strong>KSh {fee.scheduled.toLocaleString('en-KE')}</strong>
                  </div>
                  <div>
                    <span className="block font-sans text-[10px] text-slate-600">Paid</span>
                    <strong className="text-emerald-700">KSh {fee.paid.toLocaleString('en-KE')}</strong>
                  </div>
                  <div>
                    <span className="block font-sans text-[10px] text-slate-600">Balance</span>
                    <strong className={fee.balance > 0 ? 'text-red-700' : 'text-emerald-700'}>
                      KSh {Math.max(0, fee.balance).toLocaleString('en-KE')}
                    </strong>
                  </div>
                </div>
              </div>
            )}
            <div className={showFees && fee.scheduled > 0 ? 'border-t border-slate-200/80 pt-1.5' : ''}>
              <p
                className="text-[10px] font-bold uppercase tracking-wide"
                style={{ color: theme.badgeText }}
              >
                Conduct &amp; Term Dates
              </p>
              <p className="mt-0.5 text-slate-700">
                Discipline Notes: <strong>{disciplineCount}</strong>
                {closingDate ? ` · Closed: ${closingDate}` : ''}
                {openingDate ? ` · Opens: ${openingDate}` : ''}
              </p>
            </div>
            {competencies.length > 0 && (
              <div className="border-t border-slate-200/80 pt-1.5">
                <p
                  className="text-[10px] font-bold uppercase tracking-wide"
                  style={{ color: theme.badgeText }}
                >
                  CBC Competency Highlights
                </p>
                <p className="mt-0.5 text-slate-700">
                  {competencies.map((c) => `${c.subject}: ${c.strand} (${c.level})`).join(' · ')}
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Remarks */}
        <div className="space-y-1.5 text-[11px]">
          <p
            className="rounded-md border px-2.5 py-1.5"
            style={{ backgroundColor: theme.soft, borderColor: theme.softBorder }}
          >
            <strong style={{ color: theme.badgeText }}>Class Teacher:</strong>{' '}
            {automaticRemark(row, 'class')}
          </p>
          <p
            className="rounded-md border px-2.5 py-1.5"
            style={{ backgroundColor: theme.soft, borderColor: theme.softBorder }}
          >
            <strong style={{ color: theme.badgeText }}>HOD:</strong> {automaticRemark(row, 'hod')}
          </p>
          <p
            className="rounded-md border px-2.5 py-1.5"
            style={{ backgroundColor: theme.soft, borderColor: theme.softBorder }}
          >
            <strong style={{ color: theme.badgeText }}>Principal:</strong>{' '}
            {automaticRemark(row, 'principal')}
          </p>
        </div>

        {/* Grading & 3-Color Performance Legend */}
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 px-2.5 py-1.5 text-[10px] text-slate-600">
          <span>
            <strong>{row.system === 'CBC' ? 'CBC Key:' : '8-4-4 Key:'}</strong> {bandKey.join(' · ')}
          </span>
          <span className="font-medium">
            Report Colours:{' '}
            <strong style={{ color: '#0F6B46' }}>Green (75%+ / EE)</strong>
            {' · '}
            <strong style={{ color: '#A16207' }}>Yellow (50–74% / ME)</strong>
            {' · '}
            <strong style={{ color: '#4B5563' }}>Gray (&lt;50% / AE–BE)</strong>
          </span>
        </div>

        <div className="mt-7 grid grid-cols-3 gap-6 text-center text-xs">
          <div className="border-t pt-1.5" style={{ borderColor: theme.outerBorder }}>
            Class Teacher
          </div>
          <div className="border-t pt-1.5" style={{ borderColor: theme.outerBorder }}>
            Head of Department
          </div>
          <div className="border-t pt-1.5" style={{ borderColor: theme.outerBorder }}>
            Principal / Stamp
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400">
          <span>
            {examNames.length > 0 ? `Assessments: ${examNames.join(', ')}` : ''}
          </span>
          <span className="font-mono">Verification Ref: {refCode}</span>
        </div>
      </div>
    </article>
  );
}

function formatSignedNum(val: number | null | undefined, suffix = ''): { text: string; cls: string } {
  if (typeof val !== 'number' || !Number.isFinite(val)) {
    return { text: '—', cls: 'text-slate-400' };
  }
  const rounded = Math.round(val * 10) / 10;
  const display = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  if (rounded > 0) return { text: `+${display}${suffix}`, cls: 'text-emerald-700 font-semibold' };
  if (rounded < 0) return { text: `${display}${suffix}`, cls: 'text-red-700 font-semibold' };
  return { text: `0${suffix}`, cls: 'text-slate-600' };
}

function formatSignedPts(
  val: number | null | undefined,
  maxDecimals = 4,
): { text: string; cls: string } {
  if (typeof val !== 'number' || !Number.isFinite(val)) {
    return { text: '—', cls: 'text-slate-400' };
  }
  const rounded = Number(val.toFixed(maxDecimals));
  if (rounded > 0) return { text: `+${rounded}`, cls: 'text-emerald-700 font-medium' };
  if (rounded < 0) return { text: String(rounded), cls: 'text-slate-700 font-medium' };
  return { text: '0', cls: 'text-slate-600' };
}

function buildCohortRankLookup(cohortRows?: ComputedLearnerRow[]) {
  const map = new Map<string, ComputedLearnerRow>();
  (cohortRows || []).forEach((cr) => {
    map.set(`${cr.className}|${cr.student.adm}`, cr);
  });
  return map;
}

export function MeritBroadsheetTable({
  school,
  rows,
  subjects,
  system,
  prevRows,
  prevExamLabel,
  cohortRows,
  bannerTitle,
  showClassCol = true,
  compact = false,
}: {
  school: SchoolData;
  rows: ComputedLearnerRow[];
  subjects: string[];
  system: CurriculumSystem;
  prevRows?: ComputedLearnerRow[];
  prevExamLabel?: string;
  cohortRows?: ComputedLearnerRow[];
  bannerTitle?: string;
  showClassCol?: boolean;
  compact?: boolean;
}) {
  const isCbc = system === 'CBC';
  const prevByKey = new Map<string, ComputedLearnerRow>();
  (prevRows || []).forEach((pr) => {
    prevByKey.set(`${pr.className}|${pr.student.adm}`, pr);
    prevByKey.set(pr.student.adm, pr);
  });
  const cohortLookup = buildCohortRankLookup(cohortRows);

  const scored = rows.filter((r) => r.overall !== null);
  const classMeanExact = scored.length
    ? scored.reduce((a, r) => a + (r.overall || 0), 0) / scored.length
    : null;
  const classTotalMean = scored.length
    ? scored.reduce((a, r) => a + r.total, 0) / scored.length
    : null;
  const classMeanPts = scored.length
    ? scored.reduce((a, r) => a + r.meanPoints, 0) / scored.length
    : null;
  const classTotalPtsMean = scored.length
    ? scored.reduce((a, r) => a + r.points, 0) / scored.length
    : null;

  const devList: number[] = [];
  rows.forEach((r) => {
    const prev = prevByKey.get(`${r.className}|${r.student.adm}`) || prevByKey.get(r.student.adm);
    if (r.overall !== null && prev && prev.overall !== null) {
      devList.push(r.meanPoints - prev.meanPoints);
    }
  });
  const classMeanDev = devList.length
    ? devList.reduce((a, b) => a + b, 0) / devList.length
    : null;

  const subjectSummary = subjects.map((sub) => {
    const vals = rows
      .map((r) => r.subjectMarks.find((m) => m.sub === sub)?.pct)
      .filter((v): v is number => v !== null && v !== undefined);
    const mean = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
    const meanPts = vals.length
      ? vals.reduce((a, pct) => a + computeGradePoints(Math.round(pct), system, school.gradingScale), 0) /
        vals.length
      : null;
    return { sub, count: vals.length, mean, meanPts };
  });

  const hasPrev = Boolean(prevRows && prevRows.length > 0);
  const hasIncomplete = rows.some(
    (r) => r.recorded > 0 && r.expectedSubjects >= 2 && r.recorded < r.expectedSubjects,
  );
  const cellPad = compact ? 'px-1 py-[3px]' : 'px-1.5 py-1';
  const baseCols =
    (showClassCol ? 3 : 3) + // ADMNO, NAME, STR
    (isCbc ? 1 : 0) + // PATHWAY
    subjects.length +
    7 + // SBJ, TT MKS, MN MKS, PL/GRADE, TT PTS, MN PTS, DEV
    2 + // STR POS, OVR POS
    (isCbc ? 2 : 0); // PTH POS, STR PTH POS

  return (
    <div className="w-full overflow-x-auto">
      <table className={`w-full border-collapse border border-slate-700 ${compact ? 'text-[9px]' : 'text-[10.5px]'}`}>
        <thead>
          {bannerTitle && (
            <tr className="bg-white text-[#0F1F33]">
              <th
                colSpan={baseCols}
                className="border border-slate-700 px-2 py-1 text-center text-[10.5px] font-bold uppercase tracking-wide"
              >
                {bannerTitle}
              </th>
            </tr>
          )}
          <tr className="bg-slate-100 font-bold text-[#0F1F33]">
            <th className={`border border-slate-700 ${cellPad} text-left whitespace-nowrap`}>ADMNO</th>
            <th className={`border border-slate-700 ${cellPad} text-left whitespace-nowrap min-w-[118px]`}>
              NAME
            </th>
            <th className={`border border-slate-700 ${cellPad} text-left whitespace-nowrap`}>STR</th>
            {isCbc && (
              <th className={`border border-slate-700 ${cellPad} text-left whitespace-nowrap`}>
                PATHWAY
              </th>
            )}
            {subjects.map((sub) => (
              <th
                key={sub}
                title={sub}
                className={`border border-slate-700 ${cellPad} text-left whitespace-nowrap`}
              >
                {subjectCode(sub)}
              </th>
            ))}
            <th className={`border border-slate-700 ${cellPad} text-center whitespace-nowrap`}>SBJ</th>
            <th className={`border border-slate-700 ${cellPad} text-left whitespace-nowrap`}>
              TT MKS
            </th>
            <th className={`border border-slate-700 ${cellPad} text-left whitespace-nowrap`}>
              MN MKS
            </th>
            <th className={`border border-slate-700 ${cellPad} text-left whitespace-nowrap`}>
              {isCbc ? 'PL' : 'GRD'}
            </th>
            <th className={`border border-slate-700 ${cellPad} text-left whitespace-nowrap`}>
              TT PTS
            </th>
            <th className={`border border-slate-700 ${cellPad} text-left whitespace-nowrap`}>
              MN PTS
            </th>
            <th
              title={hasPrev && prevExamLabel ? `Mean points deviation vs ${prevExamLabel}` : 'Mean points deviation vs previous exam'}
              className={`border border-slate-700 ${cellPad} text-left whitespace-nowrap`}
            >
              DEV
            </th>
            <th className={`border border-slate-700 ${cellPad} text-left whitespace-nowrap`}>
              STR POS
            </th>
            <th className={`border border-slate-700 ${cellPad} text-left whitespace-nowrap`}>
              OVR POS
            </th>
            {isCbc && (
              <>
                <th className={`border border-slate-700 ${cellPad} text-left whitespace-nowrap`}>
                  PTH POS
                </th>
                <th className={`border border-slate-700 ${cellPad} text-left whitespace-nowrap`}>
                  STR PTH POS
                </th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td
                colSpan={baseCols}
                className="border border-slate-400 px-3 py-6 text-center text-xs text-slate-500"
              >
                No learners found for this selection.
              </td>
            </tr>
          ) : (
            rows.map((r) => {
              const prev =
                prevByKey.get(`${r.className}|${r.student.adm}`) || prevByKey.get(r.student.adm);
              const devVal =
                r.overall !== null && prev && prev.overall !== null
                  ? r.meanPoints - prev.meanPoints
                  : null;
              const devFmt = formatSignedPts(devVal);
              const cohortRef = cohortLookup.get(`${r.className}|${r.student.adm}`);
              const strPos = cohortRef?.streamPos ?? r.streamPos;
              const ovrPos = cohortRef?.overallPos ?? r.overallPos;
              const pthPos = cohortRef?.pathwayPos ?? r.pathwayPos;
              const strPthPos = cohortRef?.streamPathwayPos ?? r.streamPathwayPos;

              return (
                <tr key={`${r.className}-${r.student.adm}`} className="bg-white even:bg-slate-50/50">
                  <td className={`border border-slate-500 ${cellPad} font-mono tabular-nums whitespace-nowrap align-top`}>
                    {r.student.adm}
                  </td>
                  <td className={`border border-slate-500 ${cellPad} font-medium align-top leading-tight`}>
                    {r.student.name}
                  </td>
                  <td className={`border border-slate-500 ${cellPad} whitespace-nowrap align-top`}>
                    {r.streamName}
                  </td>
                  {isCbc && (
                    <td className={`border border-slate-500 ${cellPad} uppercase align-top leading-tight`}>
                      {r.pathway}
                    </td>
                  )}
                  {r.subjectMarks.map((m) => (
                    <td
                      key={m.sub}
                      className={`border border-slate-500 ${cellPad} font-mono tabular-nums align-top whitespace-nowrap`}
                    >
                      {m.pct === null ? null : (
                        <span className="inline-flex flex-col leading-[1.15]">
                          <span>{formatNumTrim(m.pct, 1)}</span>
                          <span className="text-[8px] font-medium text-slate-700">
                            {computeGrade(Math.round(m.pct), r.system, school.gradingScale)}
                          </span>
                        </span>
                      )}
                    </td>
                  ))}
                  <td className={`border border-slate-500 ${cellPad} text-center font-mono tabular-nums align-top`}>
                    {r.recorded}
                  </td>
                  <td className={`border border-slate-500 ${cellPad} font-mono tabular-nums align-top whitespace-nowrap`}>
                    {r.recorded === 0 ? '—' : formatNumTrim(r.total, 1)}
                  </td>
                  <td className={`border border-slate-500 ${cellPad} font-mono tabular-nums align-top whitespace-nowrap`}>
                    {r.overall === null ? '—' : formatNumTrim(r.overall, 2)}
                  </td>
                  <td className={`border border-slate-500 ${cellPad} font-semibold align-top whitespace-nowrap`}>
                    {r.grade}
                  </td>
                  <td className={`border border-slate-500 ${cellPad} font-mono tabular-nums align-top whitespace-nowrap`}>
                    {r.recorded === 0 ? '—' : r.points}
                  </td>
                  <td className={`border border-slate-500 ${cellPad} font-mono tabular-nums align-top whitespace-nowrap`}>
                    {r.recorded === 0 ? '—' : formatPoints(r.meanPoints, 4)}
                  </td>
                  <td
                    className={`border border-slate-500 ${cellPad} font-mono tabular-nums align-top whitespace-nowrap ${devFmt.cls}`}
                  >
                    {devFmt.text}
                  </td>
                  <td className={`border border-slate-500 ${cellPad} font-mono tabular-nums align-top whitespace-nowrap`}>
                    {strPos}
                  </td>
                  <td className={`border border-slate-500 ${cellPad} font-mono tabular-nums align-top whitespace-nowrap`}>
                    {ovrPos}
                  </td>
                  {isCbc && (
                    <>
                      <td className={`border border-slate-500 ${cellPad} font-mono tabular-nums align-top whitespace-nowrap`}>
                        {pthPos}
                      </td>
                      <td className={`border border-slate-500 ${cellPad} font-mono tabular-nums align-top whitespace-nowrap`}>
                        {strPthPos}
                      </td>
                    </>
                  )}
                </tr>
              );
            })
          )}
        </tbody>
        {rows.length > 0 && (
          <tfoot>
            <tr className="bg-slate-100 font-bold text-[#0F1F33]">
              <td
                colSpan={isCbc ? 4 : 3}
                className={`border border-slate-700 ${cellPad} text-left uppercase`}
              >
                Mean / Summary
              </td>
              {subjectSummary.map((st) => (
                <td
                  key={st.sub}
                  className={`border border-slate-700 ${cellPad} font-mono tabular-nums whitespace-nowrap`}
                >
                  {st.mean === null ? (
                    '—'
                  ) : (
                    <span className="inline-flex flex-col leading-[1.15]">
                      <span>{formatNumTrim(st.mean, 1)}</span>
                      <span className="text-[8px] font-semibold text-[#0F6B46]">
                        {st.meanPts === null
                          ? ''
                          : computeLevelFromMeanPoints(st.meanPts, system)}
                      </span>
                    </span>
                  )}
                </td>
              ))}
              <td className={`border border-slate-700 ${cellPad} text-center font-mono tabular-nums`}>
                {scored.length}
              </td>
              <td className={`border border-slate-700 ${cellPad} font-mono tabular-nums whitespace-nowrap`}>
                {classTotalMean === null ? '—' : formatNumTrim(classTotalMean, 1)}
              </td>
              <td className={`border border-slate-700 ${cellPad} font-mono tabular-nums whitespace-nowrap`}>
                {classMeanExact === null ? '—' : formatNumTrim(classMeanExact, 2)}
              </td>
              <td className={`border border-slate-700 ${cellPad} whitespace-nowrap`}>
                {classMeanPts === null ? '—' : computeLevelFromMeanPoints(classMeanPts, system)}
              </td>
              <td className={`border border-slate-700 ${cellPad} font-mono tabular-nums whitespace-nowrap`}>
                {classTotalPtsMean === null ? '—' : formatNumTrim(classTotalPtsMean, 1)}
              </td>
              <td className={`border border-slate-700 ${cellPad} font-mono tabular-nums whitespace-nowrap`}>
                {classMeanPts === null ? '—' : formatPoints(classMeanPts, 4)}
              </td>
              <td
                colSpan={isCbc ? 5 : 3}
                className={`border border-slate-700 ${cellPad} font-mono tabular-nums text-[8.5px] ${formatSignedPts(classMeanDev).cls}`}
              >
                {hasPrev ? `Mean Dev: ${formatSignedPts(classMeanDev).text}` : `${scored.length}/${rows.length} scored`}
              </td>
            </tr>
          </tfoot>
        )}
      </table>
      {hasIncomplete && (
        <p className="mt-1.5 text-[9.5px] text-slate-600">
          Note: Learners with fewer than {rows[0]?.expectedSubjects} recorded subjects are ranked after complete entries{isCbc ? ' and assigned BE2 pending completion' : ''}.
        </p>
      )}
    </div>
  );
}

interface GradeDistSummaryRow {
  label: string;
  counts: Record<string, number>;
  xCount: number;
  yCount: number;
  entries: number;
  meanMarks: number | null;
  meanPoints: number | null;
  levelLabel: string;
  highlight?: boolean;
}

function summarizeLearnerGroup(
  label: string,
  groupRows: ComputedLearnerRow[],
  levels: readonly string[],
  system: CurriculumSystem,
  highlight = false,
): GradeDistSummaryRow {
  const counts: Record<string, number> = {};
  levels.forEach((lv) => {
    counts[lv] = 0;
  });
  let xCount = 0;
  const yCount = 0;
  const scored = groupRows.filter((r) => r.overall !== null);
  groupRows.forEach((r) => {
    if (r.overall === null) {
      xCount += 1;
      return;
    }
    counts[r.grade] = (counts[r.grade] || 0) + 1;
  });
  const meanMarks = scored.length
    ? scored.reduce((a, r) => a + (r.overall || 0), 0) / scored.length
    : null;
  const meanPoints = scored.length
    ? scored.reduce((a, r) => a + r.meanPoints, 0) / scored.length
    : null;
  return {
    label,
    counts,
    xCount,
    yCount,
    entries: groupRows.length,
    meanMarks,
    meanPoints,
    levelLabel: performanceBandLabel(meanPoints, system),
    highlight,
  };
}

function summarizeSubjectGroup(
  school: SchoolData,
  label: string,
  groupRows: ComputedLearnerRow[],
  subName: string,
  levels: readonly string[],
  system: CurriculumSystem,
): GradeDistSummaryRow {
  const counts: Record<string, number> = {};
  levels.forEach((lv) => {
    counts[lv] = 0;
  });
  let xCount = 0;
  const yCount = 0;
  const vals: number[] = [];
  let totalPts = 0;
  groupRows.forEach((r) => {
    const pct = r.subjectMarks.find((m) => m.sub === subName)?.pct ?? null;
    if (pct === null) {
      xCount += 1;
      return;
    }
    vals.push(pct);
    const g = computeGrade(Math.round(pct), system, school.gradingScale);
    counts[g] = (counts[g] || 0) + 1;
    totalPts += computeGradePoints(Math.round(pct), system, school.gradingScale);
  });
  const meanMarks = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
  const meanPoints = vals.length ? totalPts / vals.length : null;
  return {
    label,
    counts,
    xCount,
    yCount,
    entries: vals.length,
    meanMarks,
    meanPoints,
    levelLabel: performanceBandLabel(meanPoints, system),
  };
}

function GradeDistributionTable({
  title,
  firstColHeader,
  levels,
  rows,
  levelColHeader,
}: {
  title: string;
  firstColHeader: string;
  levels: readonly string[];
  rows: GradeDistSummaryRow[];
  levelColHeader: string;
}) {
  return (
    <div className="mb-5">
      <div className="border border-b-0 border-slate-700 bg-white px-2 py-1 text-center text-[11px] font-bold uppercase tracking-wide text-[#0F1F33]">
        {title}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse border border-slate-700 text-[10px]">
          <thead>
            <tr className="bg-slate-100 font-bold text-[#0F1F33]">
              <th className="border border-slate-700 px-2 py-1.5 text-left whitespace-nowrap">
                {firstColHeader}
              </th>
              {levels.map((lv) => (
                <th
                  key={lv}
                  className="border border-slate-700 px-1.5 py-1.5 text-left font-mono whitespace-nowrap"
                >
                  {lv}
                </th>
              ))}
              <th className="border border-slate-700 px-1.5 py-1.5 text-left">X</th>
              <th className="border border-slate-700 px-1.5 py-1.5 text-left">Y</th>
              <th className="border border-slate-700 px-2 py-1.5 text-left whitespace-nowrap">
                ENTRIES
              </th>
              <th className="border border-slate-700 px-2 py-1.5 text-left whitespace-nowrap">
                MEAN MARKS
              </th>
              <th className="border border-slate-700 px-2 py-1.5 text-left whitespace-nowrap">
                MEAN POINTS
              </th>
              <th className="border border-slate-700 px-2 py-1.5 text-left whitespace-nowrap">
                {levelColHeader}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr
                key={r.label}
                className={r.highlight ? 'bg-slate-100 font-bold text-[#0F1F33]' : 'bg-white even:bg-slate-50/50'}
              >
                <td className="border border-slate-500 px-2 py-1 font-medium whitespace-nowrap">
                  {r.label}
                </td>
                {levels.map((lv) => (
                  <td
                    key={lv}
                    className="border border-slate-500 px-1.5 py-1 font-mono tabular-nums"
                  >
                    {r.counts[lv] ?? 0}
                  </td>
                ))}
                <td className="border border-slate-500 px-1.5 py-1 font-mono tabular-nums">
                  {r.xCount}
                </td>
                <td className="border border-slate-500 px-1.5 py-1 font-mono tabular-nums">
                  {r.yCount}
                </td>
                <td className="border border-slate-500 px-2 py-1 font-mono tabular-nums">
                  {r.entries}
                </td>
                <td className="border border-slate-500 px-2 py-1 font-mono tabular-nums">
                  {formatNumTrim(r.meanMarks, 1)}
                </td>
                <td className="border border-slate-500 px-2 py-1 font-mono tabular-nums">
                  {formatPoints(r.meanPoints, 4)}
                </td>
                <td className="border border-slate-500 px-2 py-1 whitespace-nowrap">
                  {r.levelLabel}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function MeritListDocument({
  school,
  title,
  subtitle,
  rows,
  subjects,
  system,
  prevRows,
  prevExamLabel,
  cohortRows,
  gradeLabel,
  showClassCol = true,
}: {
  school: SchoolData;
  title: string;
  subtitle: string;
  rows: ComputedLearnerRow[];
  subjects: string[];
  system: CurriculumSystem;
  prevRows?: ComputedLearnerRow[];
  prevExamLabel?: string;
  cohortRows?: ComputedLearnerRow[];
  gradeLabel?: string;
  showClassCol?: boolean;
}) {
  const isCbc = system === 'CBC';
  const levels = isCbc ? CBC_LEVELS : GRADES_844;
  const resolvedCohortRows = cohortRows && cohortRows.length > 0 ? cohortRows : rows;
  const resolvedGradeLabel =
    gradeLabel ||
    (rows[0]?.className ? rows[0].className.replace(/\s+[A-Za-z]+$/, '') : 'Cohort');
  const displayClassLabel =
    !showClassCol && rows[0]?.className ? rows[0].className : resolvedGradeLabel;

  // Build Grade Breakdown table rows (every stream in the cohort sorted by Mean Points desc + Total Grade row)
  const streamsMap = new Map<string, ComputedLearnerRow[]>();
  resolvedCohortRows.forEach((r) => {
    if (!streamsMap.has(r.className)) streamsMap.set(r.className, []);
    streamsMap.get(r.className)!.push(r);
  });
  const streamBreakdownRows = Array.from(streamsMap.entries())
    .map(([cn, list]) => summarizeLearnerGroup(cn, list, levels, system))
    .sort((a, b) => (b.meanPoints ?? -1) - (a.meanPoints ?? -1));
  const gradeTotalRow = summarizeLearnerGroup(
    resolvedGradeLabel,
    resolvedCohortRows,
    levels,
    system,
    true,
  );
  const gradeBreakdownRows =
    streamBreakdownRows.length > 1 ? [...streamBreakdownRows, gradeTotalRow] : streamBreakdownRows;

  // Build Class Grade Summary table rows (Class/Grade overall row + every subject sorted by Mean Points desc)
  const classSummaryTopRow = summarizeLearnerGroup(displayClassLabel, rows, levels, system, true);
  const subjectSummaryRows = subjects
    .map((sub) => summarizeSubjectGroup(school, sub, rows, sub, levels, system))
    .sort((a, b) => (b.meanPoints ?? -1) - (a.meanPoints ?? -1));
  const classGradeSummaryRows = [classSummaryTopRow, ...subjectSummaryRows];

  const bannerText = `${title} — (${subtitle})`;

  return (
    <div className="space-y-6">
      {/* Main Merit Broadsheet Pages (Pages 1–3 style) */}
      <section className="print-sheet print-page-break rounded-lg border border-slate-300 bg-white p-5 text-slate-900">
        {/* School Crest Header matching official Kenyan school merit sheet */}
        <div className="mb-3 flex items-center gap-4 pb-2">
          {school.profile.logo && (
            <img
              src={school.profile.logo}
              alt={`${school.profile.name} logo`}
              className="h-14 w-14 shrink-0 object-contain"
            />
          )}
          <div className="flex-1 text-center">
            <h1 className="text-lg font-bold uppercase tracking-wide text-[#0F6B46]">
              {school.profile.name || school.name}
            </h1>
            {school.profile.county && (
              <p className="text-[11px] font-semibold text-[#0F1F33]">{school.profile.county}</p>
            )}
            {school.profile.phone && (
              <p className="text-[11px] font-semibold text-[#0F1F33]">
                Phone: {school.profile.phone}
              </p>
            )}
            {school.profile.email && (
              <p className="text-[11px] font-semibold text-[#0F1F33]">
                Email: {school.profile.email}
              </p>
            )}
          </div>
          {school.profile.logo && <div className="h-14 w-14 shrink-0" />}
        </div>

        <MeritBroadsheetTable
          school={school}
          rows={rows}
          subjects={subjects}
          system={system}
          prevRows={prevRows}
          prevExamLabel={prevExamLabel}
          cohortRows={resolvedCohortRows}
          bannerTitle={bannerText}
          showClassCol={showClassCol}
          compact
        />
      </section>

      {/* Dedicated Summary Sheet (Page 4 style: Grade Breakdown + Class Grade Summary) */}
      <section className="print-sheet rounded-lg border border-slate-300 bg-white p-5 text-slate-900">
        <GradeDistributionTable
          title={`${resolvedGradeLabel} – Grade Breakdown`}
          firstColHeader="FORM"
          levels={levels}
          rows={gradeBreakdownRows}
          levelColHeader={isCbc ? 'PERFORMANCE LEVEL' : 'GRADE'}
        />

        <GradeDistributionTable
          title={`${displayClassLabel} – Class Grade Summary`}
          firstColHeader="SUBJECT"
          levels={levels}
          rows={classGradeSummaryRows}
          levelColHeader={isCbc ? 'PERFORMANCE LEVEL' : 'GRADE'}
        />

        <div className="mt-8 grid grid-cols-3 gap-6 text-center text-xs">
          <div className="border-t border-slate-600 pt-1.5">Class Teacher / HOD</div>
          <div className="border-t border-slate-600 pt-1.5">Head of Examination</div>
          <div className="border-t border-slate-600 pt-1.5">Principal &amp; School Stamp</div>
        </div>
      </section>
    </div>
  );
}

export function ReleaseFormDocument({
  school,
  gradeLabel,
  classNames,
  system,
  modeLabel,
  examNames,
  rows,
  subjects,
  prevRows,
  prevExamLabel,
  missingCount,
  released,
  releasedAt,
  releasedByName,
  releasedByRole,
  closingDate,
  openingDate,
  smsReadyCount,
  smsUnitsTotal,
  compactBreakAfter = true,
}: {
  school: SchoolData;
  gradeLabel: string;
  classNames: string[];
  system: CurriculumSystem;
  modeLabel: string;
  examNames: string[];
  rows: ComputedLearnerRow[];
  subjects: string[];
  prevRows?: ComputedLearnerRow[];
  prevExamLabel?: string;
  missingCount: number;
  released: boolean;
  releasedAt: string;
  releasedByName: string;
  releasedByRole: string;
  closingDate?: string;
  openingDate?: string;
  smsReadyCount?: number;
  smsUnitsTotal?: number;
  compactBreakAfter?: boolean;
}) {
  const isCbc = system === 'CBC';
  const levels = isCbc ? CBC_LEVELS : GRADES_844;
  const avgOf = (vals: number[]): number | null =>
    vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;

  const prevByKey = new Map<string, ComputedLearnerRow>();
  (prevRows || []).forEach((pr) => {
    prevByKey.set(`${pr.className}|${pr.student.adm}`, pr);
    prevByKey.set(pr.student.adm, pr);
  });

  const getPrevRow = (r: ComputedLearnerRow) =>
    prevByKey.get(`${r.className}|${r.student.adm}`) || prevByKey.get(r.student.adm) || null;

  const scored = rows.filter((r) => r.overall !== null);
  const cohortMeanMarks = avgOf(scored.map((r) => r.overall || 0));
  const cohortMeanPoints = avgOf(scored.map((r) => r.meanPoints));
  const cohortBandLabel = performanceBandLabel(cohortMeanPoints, system);

  const prevScoredAll = (prevRows || []).filter((pr) => pr.overall !== null);
  const prevCohortMeanMarks = avgOf(prevScoredAll.map((pr) => pr.overall || 0));
  const prevCohortMeanPoints = avgOf(prevScoredAll.map((pr) => pr.meanPoints));
  const overallMmDev =
    cohortMeanMarks !== null && prevCohortMeanMarks !== null
      ? cohortMeanMarks - prevCohortMeanMarks
      : null;
  const overallMpDev =
    cohortMeanPoints !== null && prevCohortMeanPoints !== null
      ? cohortMeanPoints - prevCohortMeanPoints
      : null;

  interface FullDistRow {
    label: string;
    counts: Record<string, number>;
    xCount: number;
    yCount: number;
    entries: number;
    meanMarks: number | null;
    mmDev: number | null;
    meanPoints: number | null;
    mpDev: number | null;
    levelLabel: string;
    teacher: string;
    isTotal?: boolean;
  }

  const buildLearnerDistRow = (
    label: string,
    groupRows: ComputedLearnerRow[],
    teacher: string,
    isTotal = false,
  ): FullDistRow => {
    const counts: Record<string, number> = {};
    levels.forEach((lv) => {
      counts[lv] = 0;
    });
    let xCount = 0;
    const gScored = groupRows.filter((r) => r.overall !== null);
    groupRows.forEach((r) => {
      if (r.overall === null) {
        xCount += 1;
        return;
      }
      counts[r.grade] = (counts[r.grade] || 0) + 1;
    });
    const mMarks = avgOf(gScored.map((r) => r.overall || 0));
    const mPts = avgOf(gScored.map((r) => r.meanPoints));
    const prevMatched = groupRows
      .map((r) => getPrevRow(r))
      .filter((pr): pr is ComputedLearnerRow => Boolean(pr && pr.overall !== null));
    const pMarks = avgOf(prevMatched.map((pr) => pr.overall || 0));
    const pPts = avgOf(prevMatched.map((pr) => pr.meanPoints));
    return {
      label,
      counts,
      xCount,
      yCount: 0,
      entries: groupRows.length,
      meanMarks: mMarks,
      mmDev: mMarks !== null && pMarks !== null ? mMarks - pMarks : null,
      meanPoints: mPts,
      mpDev: mPts !== null && pPts !== null ? mPts - pPts : null,
      levelLabel: performanceBandLabel(mPts, system),
      teacher,
      isTotal,
    };
  };

  const buildSubjectDistRow = (
    label: string,
    groupRows: ComputedLearnerRow[],
    prevGroupRows: ComputedLearnerRow[],
    subName: string,
    teacher: string,
    isTotal = false,
  ): FullDistRow => {
    const counts: Record<string, number> = {};
    levels.forEach((lv) => {
      counts[lv] = 0;
    });
    let xCount = 0;
    const vals: number[] = [];
    let totalPts = 0;
    groupRows.forEach((r) => {
      const pct = r.subjectMarks.find((m) => m.sub === subName)?.pct ?? null;
      if (pct === null) {
        xCount += 1;
        return;
      }
      vals.push(pct);
      const g = computeGrade(Math.round(pct), system, school.gradingScale);
      counts[g] = (counts[g] || 0) + 1;
      totalPts += computeGradePoints(Math.round(pct), system, school.gradingScale);
    });
    const prevVals: number[] = [];
    let prevTotalPts = 0;
    prevGroupRows.forEach((pr) => {
      const pct = pr.subjectMarks.find((m) => m.sub === subName)?.pct ?? null;
      if (pct === null) return;
      prevVals.push(pct);
      prevTotalPts += computeGradePoints(Math.round(pct), system, school.gradingScale);
    });
    const mMarks = avgOf(vals);
    const mPts = vals.length > 0 ? totalPts / vals.length : null;
    const pMarks = avgOf(prevVals);
    const pPts = prevVals.length > 0 ? prevTotalPts / prevVals.length : null;
    return {
      label,
      counts,
      xCount,
      yCount: 0,
      entries: vals.length,
      meanMarks: mMarks,
      mmDev: mMarks !== null && pMarks !== null ? mMarks - pMarks : null,
      meanPoints: mPts,
      mpDev: mPts !== null && pPts !== null ? mPts - pPts : null,
      levelLabel: performanceBandLabel(mPts, system),
      teacher,
      isTotal,
    };
  };

  // Stream counts for rankings like "1 / 50"
  const streamTotals = new Map<string, number>();
  classNames.forEach((cn) => {
    streamTotals.set(
      cn,
      rows.filter((r) => r.className === cn).length,
    );
  });

  // Grade / Overall Summary rows (sorted by Mean Points desc + Grade Total row)
  const overallStreamRows = classNames
    .map((cn) => {
      const sRows = rows.filter((r) => r.className === cn);
      return buildLearnerDistRow(cn, sRows, getClassTeacherName(school, cn));
    })
    .sort((a, b) => (b.meanPoints ?? -1) - (a.meanPoints ?? -1));
  const gradeOverallTotalRow = buildLearnerDistRow(
    gradeLabel,
    rows,
    releasedByName || school.hoe.name || '—',
    true,
  );
  const overallGradeSummaryRows =
    overallStreamRows.length > 1
      ? [...overallStreamRows, gradeOverallTotalRow]
      : overallStreamRows;

  // Class Grade Summary rows (Grade row first, then every subject sorted by Mean Points desc)
  const subjectStatsRows = subjects
    .map((sub) =>
      buildSubjectDistRow(
        sub,
        rows,
        prevRows || [],
        sub,
        getSubjectTeacherNames(school, classNames, sub),
      ),
    )
    .sort((a, b) => (b.meanPoints ?? -1) - (a.meanPoints ?? -1));
  const classGradeSummaryRows: FullDistRow[] = [gradeOverallTotalRow, ...subjectStatsRows];

  // Top 10 Students - OVERALL
  const topStudents = scored.slice(0, 10);

  // Per-Subject Grade Summaries (one section per subject with entries)
  const perSubjectSections = subjects
    .map((sub) => {
      const streamRows = classNames
        .map((cn) => {
          const sRows = rows.filter((r) => r.className === cn);
          const sPrev = (prevRows || []).filter((pr) => pr.className === cn);
          const rDist = buildSubjectDistRow(
            cn,
            sRows,
            sPrev,
            sub,
            getSubjectTeacherNames(school, [cn], sub),
          );
          return rDist;
        })
        .filter((d) => d.entries > 0)
        .sort((a, b) => (b.meanPoints ?? -1) - (a.meanPoints ?? -1));
      const totalDist = buildSubjectDistRow(
        gradeLabel,
        rows,
        prevRows || [],
        sub,
        getSubjectTeacherNames(school, classNames, sub),
        true,
      );
      return { sub, streamRows, totalDist };
    })
    .filter((sec) => sec.totalDist.entries > 0);

  // Helper to render official full Grade Summary table (matches sample PDF Pages 1-5)
  const renderFullDistTable = (
    firstHeader: string,
    teacherHeader: string,
    distRows: FullDistRow[],
    tableCaption?: string,
  ) => (
    <div className="mb-3">
      {tableCaption && (
        <p className="mb-1 text-[10px] font-semibold text-slate-700">{tableCaption}</p>
      )}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse border border-slate-600 text-[8.5px]">
          <thead>
            <tr className="bg-slate-100 font-bold text-[#0F1F33]">
              <th className="border border-slate-600 px-1.5 py-1 text-left whitespace-nowrap">
                {firstHeader}
              </th>
              {levels.map((lv) => (
                <th
                  key={lv}
                  className="border border-slate-600 px-1 py-1 text-center font-mono whitespace-nowrap"
                >
                  {lv}
                </th>
              ))}
              <th className="border border-slate-600 px-1 py-1 text-center">X</th>
              <th className="border border-slate-600 px-1 py-1 text-center">Y</th>
              <th className="border border-slate-600 px-1 py-1 text-center whitespace-nowrap">
                ENTRIES
              </th>
              <th className="border border-slate-600 px-1 py-1 text-right whitespace-nowrap">
                MEAN<br />MARKS
              </th>
              <th className="border border-slate-600 px-1 py-1 text-right whitespace-nowrap">
                MM<br />DEV
              </th>
              <th className="border border-slate-600 px-1 py-1 text-right whitespace-nowrap">
                MEAN<br />POINTS
              </th>
              <th className="border border-slate-600 px-1 py-1 text-right whitespace-nowrap">
                MP<br />DEV
              </th>
              <th className="border border-slate-600 px-1.5 py-1 text-left whitespace-nowrap">
                {isCbc ? 'PERFORMANCE LEVEL' : 'GRADE BAND'}
              </th>
              <th className="border border-slate-600 px-1.5 py-1 text-left whitespace-nowrap">
                {teacherHeader}
              </th>
            </tr>
          </thead>
          <tbody>
            {distRows.map((d) => {
              const mmF = formatSignedPts(d.mmDev, 2);
              const mpF = formatSignedPts(d.mpDev, 4);
              return (
                <tr
                  key={`${firstHeader}-${d.label}`}
                  className={
                    d.isTotal
                      ? 'bg-slate-100 font-bold text-[#0F1F33]'
                      : 'bg-white even:bg-slate-50/50'
                  }
                >
                  <td className="border border-slate-400 px-1.5 py-1 font-medium whitespace-nowrap">
                    {d.label}
                  </td>
                  {levels.map((lv) => (
                    <td
                      key={lv}
                      className="border border-slate-400 px-1 py-1 text-center font-mono tabular-nums"
                    >
                      {d.counts[lv] ?? 0}
                    </td>
                  ))}
                  <td className="border border-slate-400 px-1 py-1 text-center font-mono tabular-nums">
                    {d.xCount}
                  </td>
                  <td className="border border-slate-400 px-1 py-1 text-center font-mono tabular-nums">
                    {d.yCount}
                  </td>
                  <td className="border border-slate-400 px-1 py-1 text-center font-mono tabular-nums">
                    {d.entries}
                  </td>
                  <td className="border border-slate-400 px-1 py-1 text-right font-mono tabular-nums">
                    {formatNumTrim(d.meanMarks, 1)}
                  </td>
                  <td className={`border border-slate-400 px-1 py-1 text-right font-mono tabular-nums ${mmF.cls}`}>
                    {mmF.text}
                  </td>
                  <td className="border border-slate-400 px-1 py-1 text-right font-mono tabular-nums">
                    {formatPoints(d.meanPoints, 4)}
                  </td>
                  <td className={`border border-slate-400 px-1 py-1 text-right font-mono tabular-nums ${mpF.cls}`}>
                    {mpF.text}
                  </td>
                  <td className="border border-slate-400 px-1.5 py-1 whitespace-nowrap">
                    {d.levelLabel}
                  </td>
                  <td className="border border-slate-400 px-1.5 py-1 leading-tight">
                    {d.teacher}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );

  // SVG Slope / Area Chart: Performance of Streams in Assessment (Page 1 sample)
  const maxPtsScale = isCbc ? 8 : 12;
  const streamChartItems = overallStreamRows.filter((s) => s.meanPoints !== null);
  const renderStreamSlopeChart = () => {
    if (streamChartItems.length === 0) {
      return <p className="py-6 text-center text-[10px] text-slate-400">No stream data yet</p>;
    }
    const w = 360;
    const h = 112;
    const padL = 24;
    const padR = 14;
    const padT = 12;
    const padB = 34;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const maxV = Math.max(maxPtsScale, ...streamChartItems.map((s) => s.meanPoints || 0));
    const stepX = streamChartItems.length > 1 ? plotW / (streamChartItems.length - 1) : 0;
    const pts = streamChartItems.map((s, i) => ({
      x: streamChartItems.length > 1 ? padL + i * stepX : padL + plotW / 2,
      y: padT + plotH - ((s.meanPoints || 0) / maxV) * plotH,
      label: s.label.replace(gradeLabel, '').trim() || s.label,
      val: s.meanPoints || 0,
    }));
    const lineD = pts
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ');
    const areaD =
      pts.length > 1
        ? `${lineD} L ${pts[pts.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${pts[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
        : '';

    return (
      <svg viewBox={`0 0 ${w} ${h}`} className="h-[112px] w-full">
        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const y = padT + plotH - t * plotH;
          return (
            <g key={t}>
              <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="#CBD5E1" strokeWidth="0.6" />
              <text x={padL - 4} y={y + 2.5} textAnchor="end" fontSize="6.5" fill="#64748B">
                {(t * maxV).toFixed(0)}
              </text>
            </g>
          );
        })}
        {areaD && <path d={areaD} fill="#475569" fillOpacity="0.28" />}
        {pts.length > 1 ? (
          <path d={lineD} fill="none" stroke="#334155" strokeWidth="1.6" />
        ) : (
          <rect
            x={pts[0].x - 16}
            y={pts[0].y}
            width="32"
            height={padT + plotH - pts[0].y}
            fill="#334155"
            fillOpacity="0.6"
          />
        )}
        {pts.map((p) => (
          <g key={p.label}>
            <circle cx={p.x} cy={p.y} r="2.2" fill="#0F6B46" />
            <text
              x={p.x}
              y={padT + plotH + 8}
              textAnchor="end"
              fontSize="6.2"
              fill="#334155"
              transform={`rotate(-32 ${p.x} ${padT + plotH + 8})`}
            >
              {p.label.slice(0, 12)}
            </text>
          </g>
        ))}
      </svg>
    );
  };

  // Dual Bar Charts for Page 3 (Mean Points by Subject + Students per Performance Level)
  const renderSubjectBarChart = () => {
    const items = subjectStatsRows.filter((s) => s.meanPoints !== null);
    if (items.length === 0) return null;
    const w = 360;
    const h = 135;
    const padL = 22;
    const padR = 8;
    const padT = 14;
    const padB = 30;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const slotW = plotW / items.length;
    const barW = Math.max(5, Math.min(18, slotW * 0.65));
    const maxV = maxPtsScale;

    return (
      <div className="rounded border border-slate-300 bg-white p-2">
        <p className="mb-1 text-center text-[9.5px] font-bold uppercase tracking-wide text-[#0F1F33]">
          Mean Points by Subject
        </p>
        <svg viewBox={`0 0 ${w} ${h}`} className="h-[135px] w-full">
          {[0, 0.25, 0.5, 0.75, 1].map((t) => {
            const y = padT + plotH - t * plotH;
            return (
              <g key={t}>
                <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="#E2E8F0" strokeWidth="0.6" />
                <text x={padL - 3} y={y + 2.5} textAnchor="end" fontSize="6.5" fill="#64748B">
                  {(t * maxV).toFixed(0)}
                </text>
              </g>
            );
          })}
          {items.map((it, i) => {
            const val = it.meanPoints || 0;
            const bh = (Math.min(maxV, val) / maxV) * plotH;
            const bx = padL + i * slotW + (slotW - barW) / 2;
            const by = padT + plotH - bh;
            return (
              <g key={it.label}>
                <rect x={bx} y={by} width={barW} height={bh} fill="#334155" rx="1" />
                <text
                  x={bx + barW / 2}
                  y={padT + plotH + 7}
                  textAnchor="end"
                  fontSize="6"
                  fill="#334155"
                  transform={`rotate(-45 ${bx + barW / 2} ${padT + plotH + 7})`}
                >
                  {subjectCode(it.label)}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    );
  };

  const renderLevelDistBarChart = () => {
    const distLabels = [...levels, 'X', 'Y'];
    const distCounts = distLabels.map((lb) =>
      lb === 'X'
        ? gradeOverallTotalRow.xCount
        : lb === 'Y'
          ? gradeOverallTotalRow.yCount
          : gradeOverallTotalRow.counts[lb] ?? 0,
    );
    const maxC = Math.max(1, ...distCounts);
    const w = 360;
    const h = 135;
    const padL = 26;
    const padR = 8;
    const padT = 16;
    const padB = 22;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const slotW = plotW / distLabels.length;
    const barW = Math.max(8, Math.min(24, slotW * 0.62));

    return (
      <div className="rounded border border-slate-300 bg-white p-2">
        <p className="mb-1 text-center text-[9.5px] font-bold uppercase tracking-wide text-[#0F1F33]">
          Students per {isCbc ? 'Performance Level' : 'Grade'}
        </p>
        <svg viewBox={`0 0 ${w} ${h}`} className="h-[135px] w-full">
          {[0, 0.25, 0.5, 0.75, 1].map((t) => {
            const y = padT + plotH - t * plotH;
            return (
              <g key={t}>
                <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="#E2E8F0" strokeWidth="0.6" />
                <text x={padL - 3} y={y + 2.5} textAnchor="end" fontSize="6.5" fill="#64748B">
                  {Math.round(t * maxC)}
                </text>
              </g>
            );
          })}
          {distLabels.map((lb, i) => {
            const c = distCounts[i];
            const bh = (c / maxC) * plotH;
            const bx = padL + i * slotW + (slotW - barW) / 2;
            const by = padT + plotH - bh;
            return (
              <g key={lb}>
                <rect x={bx} y={by} width={barW} height={bh} fill="#475569" rx="1" />
                {c > 0 && (
                  <text
                    x={bx + barW / 2}
                    y={Math.max(8, by - 2.5)}
                    textAnchor="middle"
                    fontSize="6.2"
                    fill="#0F1F33"
                    fontWeight="bold"
                  >
                    {c}
                  </text>
                )}
                <text
                  x={bx + barW / 2}
                  y={padT + plotH + 10}
                  textAnchor="middle"
                  fontSize="6.5"
                  fill="#334155"
                >
                  {lb}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    );
  };

  const phoneReady =
    typeof smsReadyCount === 'number'
      ? smsReadyCount
      : rows.filter((r) => Boolean(r.student.parentPhone?.trim())).length;
  const cleanSchoolCode = school.code.replace(/[^A-Z0-9]/gi, '').slice(0, 6).toUpperCase();
  const cleanGradeCode = gradeLabel.replace(/[^A-Z0-9]/gi, '').slice(0, 8).toUpperCase();
  const relRef = `REL-${cleanSchoolCode}-${cleanGradeCode}-${new Date().getFullYear()}`;
  const mpDevFmt = formatSignedPts(overallMpDev, 4);
  const mmDevFmt = formatSignedPts(overallMmDev, 1);

  return (
    <div className={compactBreakAfter ? 'print-page-break space-y-6' : 'space-y-6'}>
      {/* PAGE 1: Header + Executive KPIs + Slope Chart + SUBJECT STATISTICS + CLASS GRADE SUMMARY */}
      <article className="print-sheet print-page-break rounded-lg border border-slate-300 bg-white p-5 text-slate-900">
        {/* Official Crest Header (Logo left, School details right matching sample photo) */}
        <div className="mb-2 flex items-center justify-between gap-4 border-b border-slate-300 pb-2">
          <div className="flex items-center gap-3">
            {school.profile.logo && (
              <img
                src={school.profile.logo}
                alt={`${school.profile.name} logo`}
                className="h-12 w-12 shrink-0 object-contain"
              />
            )}
          </div>
          <div className="text-right">
            <h1 className="text-base font-bold uppercase tracking-wide text-[#0F6B46]">
              {school.profile.name || school.name}
            </h1>
            {school.profile.county && (
              <p className="text-[10px] font-medium text-slate-700">{school.profile.county}</p>
            )}
            {school.profile.phone && (
              <p className="text-[10px] text-slate-700">{school.profile.phone}</p>
            )}
            {school.profile.email && (
              <p className="text-[10px] text-slate-700">{school.profile.email}</p>
            )}
          </div>
        </div>

        {/* Full-Width Dark Banner matching sample */}
        <div className="mb-3 bg-[#1F2937] px-3 py-1.5 text-center text-white">
          <p className="text-[11px] font-bold uppercase tracking-wide">
            {gradeLabel} - {modeLabel} - ({school.profile.term || systemLabel(system)})
          </p>
        </div>

        {/* Executive KPI Row + Performance of Streams Slope Chart */}
        <div className="mb-4 grid grid-cols-1 items-center gap-3 border-b border-slate-300 pb-3 sm:grid-cols-12">
          <div className="grid grid-cols-2 gap-2 sm:col-span-4">
            <div className="text-center">
              <p className="text-[9.5px] font-semibold text-slate-600">Mean Points</p>
              <p className="font-mono text-2xl font-bold leading-tight text-[#0F1F33] tabular-nums">
                {formatPoints(cohortMeanPoints, 4)}
              </p>
              <p className={`font-mono text-[10px] font-semibold tabular-nums ${mpDevFmt.cls}`}>
                {overallMpDev === null
                  ? isCbc
                    ? '8-pt scale'
                    : '12-pt scale'
                  : `${mpDevFmt.text} ${overallMpDev >= 0 ? '▲' : '▼'}`}
              </p>
            </div>
            <div className="text-center">
              <p className="text-[9.5px] font-semibold text-slate-600">Mean Marks</p>
              <p className="font-mono text-2xl font-bold leading-tight text-[#0F1F33] tabular-nums">
                {cohortMeanMarks === null ? '—' : formatNumTrim(cohortMeanMarks, 1)}
              </p>
              <p className={`font-mono text-[10px] font-semibold tabular-nums ${mmDevFmt.cls}`}>
                {overallMmDev === null
                  ? systemLabel(system)
                  : `${mmDevFmt.text} ${overallMmDev >= 0 ? '▲' : '▼'}`}
              </p>
            </div>
            <div className="col-span-2 pt-1 text-center">
              <p className="text-[9px] font-semibold uppercase tracking-wide text-slate-500">
                Mean Grade
              </p>
              <p className="text-sm font-bold text-[#0F1F33]">{cohortBandLabel}</p>
            </div>
          </div>

          <div className="sm:col-span-5">
            <p className="mb-0.5 text-center text-[9.5px] font-semibold text-slate-700">
              Performance of Streams in Assessment
            </p>
            {renderStreamSlopeChart()}
          </div>

          <div className="text-center sm:col-span-3">
            <p className="text-[9.5px] font-semibold text-slate-600">
              Students who sat for the exam
            </p>
            <p className="mt-1 font-mono text-3xl font-bold leading-none text-[#0F1F33] tabular-nums">
              {scored.length}
            </p>
            <p className="mt-1 text-xs font-semibold text-slate-700">Students</p>
            <p className="mt-1 text-[9px] text-slate-500">
              ({rows.length} enrolled · {missingCount} missing)
            </p>
          </div>
        </div>

        {/* SUBJECT STATISTICS Table (exact Page 1 sample table) */}
        <div className="mb-4">
          <div className="bg-slate-200/80 px-2.5 py-1 text-[10.5px] font-bold uppercase tracking-wide text-[#0F1F33]">
            SUBJECT STATISTICS
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse border border-slate-500 text-[9.5px]">
              <thead>
                <tr className="bg-white font-bold text-[#0F1F33]">
                  <th className="border border-slate-500 px-2 py-1 text-left">NAME</th>
                  <th className="border border-slate-500 px-2 py-1 text-right">POINTS</th>
                  <th className="border border-slate-500 px-2 py-1 text-right">CHANGE</th>
                  <th className="border border-slate-500 px-2 py-1 text-center">TREND</th>
                  <th className="border border-slate-500 px-2 py-1 text-left">
                    {isCbc ? 'PERFORMANCE LEVEL' : 'GRADE BAND'}
                  </th>
                </tr>
              </thead>
              <tbody>
                {subjectStatsRows.map((sr) => {
                  const chF = formatSignedPts(sr.mpDev, 4);
                  const arrow =
                    sr.mpDev === null ? '—' : sr.mpDev > 0 ? '↗' : sr.mpDev < 0 ? '↘' : '→';
                  const arrowCls =
                    sr.mpDev === null
                      ? 'text-slate-400'
                      : sr.mpDev > 0
                        ? 'text-emerald-700 font-bold'
                        : sr.mpDev < 0
                          ? 'text-slate-600 font-bold'
                          : 'text-slate-500';
                  return (
                    <tr key={sr.label} className="bg-white even:bg-slate-50/50">
                      <td className="border border-slate-400 px-2 py-1 font-medium">{sr.label}</td>
                      <td className="border border-slate-400 px-2 py-1 text-right font-mono tabular-nums">
                        {formatPoints(sr.meanPoints, 4)}
                      </td>
                      <td className={`border border-slate-400 px-2 py-1 text-right font-mono tabular-nums ${chF.cls}`}>
                        {chF.text}
                      </td>
                      <td className={`border border-slate-400 px-2 py-1 text-center text-xs ${arrowCls}`}>
                        {arrow}
                      </td>
                      <td className="border border-slate-400 px-2 py-1">{sr.levelLabel}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* CLASS GRADE SUMMARY Table (exact Page 1 & Page 2 sample table) */}
        <div>
          <div className="bg-slate-200/80 px-2.5 py-1 text-[10.5px] font-bold uppercase tracking-wide text-[#0F1F33]">
            CLASS GRADE SUMMARY
          </div>
          {renderFullDistTable('SUBJECT', 'TEACHER', classGradeSummaryRows)}
        </div>
      </article>

      {/* PAGE 2: Dual Bar Charts + OVERALL (Grade Summary - OVERALL) + Top Students - OVERALL */}
      <article className="print-sheet print-page-break rounded-lg border border-slate-300 bg-white p-5 text-slate-900">
        {/* Dual Bar Charts (exact Page 3 sample top section) */}
        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {renderSubjectBarChart()}
          {renderLevelDistBarChart()}
        </div>

        {/* OVERALL Section */}
        <div className="mb-4">
          <div className="mb-1.5 bg-slate-200/80 px-2.5 py-1 text-[10.5px] font-bold uppercase tracking-wide text-[#0F1F33]">
            OVERALL
          </div>
          {renderFullDistTable(
            'FORM',
            'CLASS TEACHER',
            overallGradeSummaryRows,
            'Grade Summary - OVERALL',
          )}
        </div>

        {/* Top Students - OVERALL (exact Page 3 & Page 4 sample table) */}
        <div>
          <p className="mb-1 text-[10.5px] font-bold text-[#0F1F33]">Top Students - OVERALL</p>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse border border-slate-600 text-[9px]">
              <thead>
                <tr className="bg-slate-100 font-bold text-[#0F1F33]">
                  <th className="border border-slate-600 px-1.5 py-1 text-left">ADMNO</th>
                  <th className="border border-slate-600 px-1.5 py-1 text-left min-w-[125px]">
                    NAME
                  </th>
                  <th className="border border-slate-600 px-1.5 py-1 text-left">STREAM</th>
                  <th className="border border-slate-600 px-1.5 py-1 text-center whitespace-nowrap">
                    STRM<br />RANK
                  </th>
                  <th className="border border-slate-600 px-1.5 py-1 text-center whitespace-nowrap">
                    OVRL<br />RANK
                  </th>
                  <th className="border border-slate-600 px-1.5 py-1 text-right whitespace-nowrap">
                    MEAN<br />MARKS
                  </th>
                  <th className="border border-slate-600 px-1.5 py-1 text-right whitespace-nowrap">
                    MM<br />DEV
                  </th>
                  <th className="border border-slate-600 px-1.5 py-1 text-right whitespace-nowrap">
                    TOTAL<br />MARKS
                  </th>
                  <th className="border border-slate-600 px-1.5 py-1 text-right whitespace-nowrap">
                    MEAN<br />POINTS
                  </th>
                  <th className="border border-slate-600 px-1.5 py-1 text-right whitespace-nowrap">
                    MP<br />DEV
                  </th>
                  <th className="border border-slate-600 px-1.5 py-1 text-left whitespace-nowrap">
                    {isCbc ? 'PERFORMANCE LEVEL' : 'GRADE'}
                  </th>
                </tr>
              </thead>
              <tbody>
                {topStudents.length === 0 ? (
                  <tr>
                    <td
                      colSpan={11}
                      className="border border-slate-400 px-3 py-4 text-center text-xs text-slate-500"
                    >
                      No scored learners found.
                    </td>
                  </tr>
                ) : (
                  topStudents.map((r) => {
                    const pr = getPrevRow(r);
                    const mmDev =
                      r.overall !== null && pr && pr.overall !== null
                        ? r.overall - pr.overall
                        : null;
                    const mpDev =
                      r.overall !== null && pr && pr.overall !== null
                        ? r.meanPoints - pr.meanPoints
                        : null;
                    const mmF = formatSignedPts(mmDev, 1);
                    const mpF = formatSignedPts(mpDev, 4);
                    const strmTot = streamTotals.get(r.className) || rows.length;
                    return (
                      <tr key={`${r.className}-${r.student.adm}`} className="bg-white even:bg-slate-50/50">
                        <td className="border border-slate-400 px-1.5 py-1 font-mono tabular-nums whitespace-nowrap">
                          {r.student.adm}
                        </td>
                        <td className="border border-slate-400 px-1.5 py-1 font-medium">
                          {r.student.name}
                        </td>
                        <td className="border border-slate-400 px-1.5 py-1 whitespace-nowrap">
                          {r.streamName}
                        </td>
                        <td className="border border-slate-400 px-1.5 py-1 text-center font-mono tabular-nums whitespace-nowrap">
                          {r.streamPos} / {strmTot}
                        </td>
                        <td className="border border-slate-400 px-1.5 py-1 text-center font-mono font-semibold tabular-nums whitespace-nowrap">
                          {r.overallPos} / {rows.length}
                        </td>
                        <td className="border border-slate-400 px-1.5 py-1 text-right font-mono tabular-nums">
                          {formatNumTrim(r.overall, 1)}
                        </td>
                        <td className={`border border-slate-400 px-1.5 py-1 text-right font-mono tabular-nums ${mmF.cls}`}>
                          {mmF.text}
                        </td>
                        <td className="border border-slate-400 px-1.5 py-1 text-right font-mono tabular-nums">
                          {formatNumTrim(r.total, 1)}
                        </td>
                        <td className="border border-slate-400 px-1.5 py-1 text-right font-mono font-semibold tabular-nums">
                          {formatPoints(r.meanPoints, 4)}
                        </td>
                        <td className={`border border-slate-400 px-1.5 py-1 text-right font-mono tabular-nums ${mpF.cls}`}>
                          {mpF.text}
                        </td>
                        <td className="border border-slate-400 px-1.5 py-1 whitespace-nowrap">
                          {performanceBandLabel(r.meanPoints, system)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </article>

      {/* PAGE 3+: Per-Subject Grade Summaries (exact Page 4 & Page 5 sample layout) + Official Sign-Off */}
      <article className="print-sheet rounded-lg border border-slate-300 bg-white p-5 text-slate-900">
        {perSubjectSections.map((sec) => (
          <div key={sec.sub} className="mb-5 break-inside-avoid">
            <div className="mb-1.5 bg-slate-200/80 px-2.5 py-1 text-[10.5px] font-bold uppercase tracking-wide text-[#0F1F33]">
              {sec.sub}
            </div>
            {renderFullDistTable(
              'FORM',
              'SUBJECT TEACHER',
              sec.streamRows.length > 1 ? [...sec.streamRows, sec.totalDist] : sec.streamRows,
              `Grade Summary - ${sec.sub.toUpperCase()}`,
            )}
          </div>
        ))}

        {/* Release Status & Authorization Sign-Off Footer */}
        <div className="mt-6 break-inside-avoid border-t-2 border-[#0F1F33] pt-3">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded border border-slate-300 bg-slate-50 px-3 py-1.5 text-[10px]">
            <div className="flex flex-wrap items-center gap-3">
              <span>
                Ref: <strong className="font-mono text-[#0F1F33]">{relRef}</strong>
              </span>
              <span
                className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                  released
                    ? 'border border-emerald-300 bg-emerald-100 text-emerald-900'
                    : 'border border-amber-300 bg-amber-100 text-amber-900'
                }`}
              >
                {released ? 'Released · Official' : 'Pre-Release Draft'}
              </span>
              <span>
                Parent SMS Ready: <strong>{phoneReady}/{rows.length}</strong>
                {typeof smsUnitsTotal === 'number' && smsUnitsTotal > 0 ? ` (~${smsUnitsTotal} units)` : ''}
              </span>
              {prevExamLabel && (
                <span>
                  Dev Baseline: <strong>{prevExamLabel}</strong>
                </span>
              )}
              {(closingDate || openingDate) && (
                <span>
                  {closingDate ? `Close: ${closingDate}` : ''}
                  {closingDate && openingDate ? ' · ' : ''}
                  {openingDate ? `Open: ${openingDate}` : ''}
                </span>
              )}
            </div>
            <span className="font-mono text-[9.5px] text-slate-600">
              {new Date(releasedAt).toLocaleString()}
            </span>
          </div>

          <div className="mt-8 grid grid-cols-2 gap-6 text-center text-xs sm:grid-cols-4">
            <div className="border-t border-slate-600 pt-1.5">
              <p className="font-semibold">Class Teacher</p>
              <p className="text-[10px] text-slate-500">Signature &amp; Date</p>
            </div>
            <div className="border-t border-slate-600 pt-1.5">
              <p className="font-semibold">Head of Department</p>
              <p className="text-[10px] text-slate-500">Verification &amp; Date</p>
            </div>
            <div className="border-t border-slate-600 pt-1.5">
              <p className="font-semibold">Head of Examination</p>
              <p className="text-[10px] text-slate-500">
                {releasedByName} ({releasedByRole})
              </p>
            </div>
            <div className="border-t border-slate-600 pt-1.5">
              <p className="font-semibold">Principal</p>
              <p className="text-[10px] text-slate-500">Signature &amp; School Stamp</p>
            </div>
          </div>
        </div>
      </article>
    </div>
  );
}

function SchoolCrestHeader({ school }: { school: SchoolData }) {
  return (
    <div className="mb-3 flex items-center gap-4 pb-2">
      {school.profile.logo && (
        <img
          src={school.profile.logo}
          alt={`${school.profile.name} logo`}
          className="h-14 w-14 shrink-0 object-contain"
        />
      )}
      <div className="flex-1 text-center">
        <h1 className="text-lg font-bold uppercase tracking-wide text-[#0F6B46]">
          {school.profile.name || school.name}
        </h1>
        {school.profile.county && (
          <p className="text-[11px] font-semibold text-[#0F1F33]">{school.profile.county}</p>
        )}
        {school.profile.phone && (
          <p className="text-[11px] font-semibold text-[#0F1F33]">
            Phone: {school.profile.phone}
          </p>
        )}
        {school.profile.email && (
          <p className="text-[11px] font-semibold text-[#0F1F33]">
            Email: {school.profile.email}
          </p>
        )}
      </div>
      {school.profile.logo && <div className="h-14 w-14 shrink-0" />}
    </div>
  );
}

function bandShortLabel(meanPts: number | null, system: CurriculumSystem): string {
  if (meanPts === null || !Number.isFinite(meanPts) || meanPts <= 0) return 'Pending';
  if (system === 'CBC') {
    if (meanPts >= 6.5) return 'Exceeding';
    if (meanPts >= 4.5) return 'Meeting';
    if (meanPts >= 2.5) return 'Approaching';
    return 'Below Exp.';
  }
  if (meanPts >= 10.5) return 'Distinction';
  if (meanPts >= 7.5) return 'Credit';
  if (meanPts >= 4.5) return 'Pass';
  return 'Below Avg.';
}

function bandToneClass(meanPts: number | null, system: CurriculumSystem): string {
  if (meanPts === null || !Number.isFinite(meanPts) || meanPts <= 0) {
    return 'bg-slate-100 text-slate-600';
  }
  const highCut = system === 'CBC' ? 6.5 : 8.5;
  const midCut = system === 'CBC' ? 4.5 : 5.5;
  if (meanPts >= highCut) return 'bg-[#DCFCE7] text-[#14532D]';
  if (meanPts >= midCut) return 'bg-[#FEF08A] text-[#1E293B]';
  return 'bg-[#E5E7EB] text-[#374151]';
}

function ReleaseMeritSystemSection({
  school,
  data,
  modeLabel,
  termLabel,
  preparedByName,
  preparedByRole,
  released,
  releasedAt,
  isLast,
}: {
  school: SchoolData;
  data: ReleaseMeritReportData;
  modeLabel: string;
  termLabel: string;
  preparedByName: string;
  preparedByRole: string;
  released: boolean;
  releasedAt: string;
  isLast: boolean;
}) {
  const isCbc = data.system === 'CBC';
  const levels = isCbc ? CBC_LEVELS : GRADES_844;
  const cleanCode = (school.code || 'SCH').replace(/[^A-Z0-9]/gi, '').slice(0, 6).toUpperCase();
  const sysTag = isCbc ? 'CBE' : '844';
  const reportRef = `RMR-${cleanCode}-${sysTag}-${new Date().getFullYear()}`;
  const schoolDevFmt = formatSignedPts(data.schoolDevPoints);
  const topOne = data.topTen[0] || null;
  const mostImp = data.mostImproved;
  const hasBaseline = Boolean(mostImp?.prevRow);

  const enhancedTotalCols =
    3 + // ADMNO, NAME, STR
    (isCbc ? 1 : 0) + // PATHWAY
    data.subjects.length +
    8 + // SBJ, TT MKS, MN MKS, PL/GRD, TT PTS, MN PTS, PREV PTS, DEV
    2 + // STR POS, OVR POS
    (isCbc ? 2 : 0) + // PTH POS, STR PTH POS
    2; // REMARK, STATUS

  const hasIncomplete = data.rows.some(
    (r) => r.recorded > 0 && r.expectedSubjects >= 2 && r.recorded < r.expectedSubjects,
  );

  const subjFooterStats = data.subjects.map((sub) => {
    const vals = data.rows
      .map((r) => r.subjectMarks.find((m) => m.sub === sub)?.pct)
      .filter((v): v is number => v !== null && v !== undefined);
    const mean = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
    const meanPts = vals.length
      ? vals.reduce((a, pct) => a + computeGradePoints(Math.round(pct), data.system, school.gradingScale), 0) /
        vals.length
      : null;
    return { sub, mean, meanPts };
  });

  const scored = data.rows.filter((r) => r.overall !== null);
  const totalMksMean = scored.length
    ? scored.reduce((a, r) => a + r.total, 0) / scored.length
    : null;
  const totalPtsMean = scored.length
    ? scored.reduce((a, r) => a + r.points, 0) / scored.length
    : null;

  return (
    <div className={isLast ? 'space-y-6' : 'print-page-break mb-8 space-y-6'}>
      {/* SHEET 1: Executive Overview + Grade Breakdown + Top Ten + Subject Analysis by Form */}
      <section className="print-sheet print-page-break rounded-lg border border-slate-300 bg-white p-5 text-slate-900">
        <SchoolCrestHeader school={school} />

        {/* Framed Title Banner */}
        <div className="mb-3 border border-slate-700 bg-[#0F6B46] px-3 py-1.5 text-center text-white">
          <p className="text-[11px] font-bold uppercase tracking-wider">
            RELEASE MERIT REPORT — {systemLabel(data.system)} — {modeLabel} ({termLabel})
          </p>
        </div>

        {/* Metadata Bar */}
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded border border-slate-300 bg-slate-50 px-3 py-1.5 text-[10.5px]">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span>
              <span className="text-slate-500">Ref:</span>{' '}
              <strong className="font-mono text-[#0F1F33]">{reportRef}</strong>
            </span>
            <span>
              <span className="text-slate-500">Forms/Grades:</span>{' '}
              <strong>{data.formLabels.join(', ') || '—'}</strong>
            </span>
            <span>
              <span className="text-slate-500">Assessment(s):</span>{' '}
              <strong>{data.examNames.join(', ') || modeLabel}</strong>
            </span>
            {data.prevExamLabel && (
              <span>
                <span className="text-slate-500">Dev Baseline:</span>{' '}
                <strong>{data.prevExamLabel}</strong>
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`rounded px-2 py-0.5 text-[9.5px] font-bold uppercase tracking-wide ${
                released
                  ? 'border border-emerald-300 bg-emerald-100 text-emerald-900'
                  : 'border border-amber-300 bg-amber-100 text-amber-900'
              }`}
            >
              {released ? 'Official Release' : 'Draft / Pre-Release'}
            </span>
            <span className="font-mono text-[10px] text-slate-600">
              {new Date(releasedAt).toLocaleDateString()}
            </span>
          </div>
        </div>

        {/* Executive KPI Summary Strip */}
        <div className="mb-4 grid grid-cols-2 gap-2 text-center sm:grid-cols-5">
          <div className="rounded border border-slate-300 bg-[#F0FDF4] p-2.5">
            <p className="text-[9.5px] font-bold uppercase tracking-wide text-[#0F6B46]">
              School Mean Marks
            </p>
            <p className="font-mono text-lg font-bold text-[#0F1F33] tabular-nums">
              {data.schoolMeanMarks === null ? '—' : `${formatNumTrim(data.schoolMeanMarks, 2)}%`}
            </p>
            <p className="text-[9.5px] font-medium text-slate-600">{data.schoolLevelLabel}</p>
          </div>
          <div className="rounded border border-slate-300 bg-slate-50 p-2.5">
            <p className="text-[9.5px] font-bold uppercase tracking-wide text-slate-600">
              School Mean Points
            </p>
            <p className="font-mono text-lg font-bold text-[#0F1F33] tabular-nums">
              {formatPoints(data.schoolMeanPoints, 4)}{' '}
              <span className="text-xs font-bold text-[#0F6B46]">{data.schoolLevelCode}</span>
            </p>
            <p className={`font-mono text-[9.5px] tabular-nums ${schoolDevFmt.cls}`}>
              {data.prevExamLabel ? `DEV ${schoolDevFmt.text}` : isCbc ? '8-pt CBE scale' : '12-pt 8-4-4 scale'}
            </p>
          </div>
          <div className="rounded border border-slate-300 bg-slate-50 p-2.5">
            <p className="text-[9.5px] font-bold uppercase tracking-wide text-slate-600">
              Total Students
            </p>
            <p className="font-mono text-lg font-bold text-[#0F1F33] tabular-nums">
              {data.totalStudents}
            </p>
            <p className="text-[9.5px] text-slate-600">
              {data.scoredStudents} scored
              {data.incompleteStudents > 0 ? ` · ${data.incompleteStudents} incomplete` : ''}
            </p>
          </div>
          <div className="rounded border border-slate-300 bg-[#FEFCE8] p-2.5">
            <p className="text-[9.5px] font-bold uppercase tracking-wide text-[#854D0E]">
              Top Student (#1)
            </p>
            <p className="truncate text-xs font-bold text-[#0F1F33]">
              {topOne ? topOne.student.name : '—'}
            </p>
            <p className="font-mono text-[9.5px] text-slate-700 tabular-nums">
              {topOne
                ? `${topOne.streamName} · ${formatNumTrim(topOne.overall, 2)}% (${topOne.grade})`
                : 'No marks'}
            </p>
          </div>
          <div className="rounded border border-slate-300 bg-[#F0FDF4] p-2.5">
            <p className="text-[9.5px] font-bold uppercase tracking-wide text-[#0F6B46]">
              {hasBaseline ? 'Most Improved' : 'Leading Scorer'}
            </p>
            <p className="truncate text-xs font-bold text-[#0F1F33]">
              {mostImp ? mostImp.row.student.name : '—'}
            </p>
            <p className="font-mono text-[9.5px] font-semibold text-emerald-700 tabular-nums">
              {mostImp && hasBaseline
                ? `${formatSignedPts(mostImp.ptsGain).text} pts (${formatSignedNum(mostImp.marksGain, '%').text})`
                : mostImp
                  ? `${formatPoints(mostImp.currMeanPts, 4)} pts`
                  : '—'}
            </p>
          </div>
        </div>

        {/* Section 1: All Grade / Form Performance */}
        <div className="mb-4">
          <div className="border border-b-0 border-slate-700 bg-slate-100 px-2 py-1 text-center text-[10.5px] font-bold uppercase tracking-wide text-[#0F1F33]">
            1. ALL GRADE / FORM PERFORMANCE ({systemLabel(data.system)})
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse border border-slate-700 text-[9.5px]">
              <thead>
                <tr className="bg-white font-bold text-[#0F1F33]">
                  <th className="border border-slate-700 px-2 py-1 text-left whitespace-nowrap">
                    FORM / GRADE
                  </th>
                  {levels.map((lv) => (
                    <th key={lv} className="border border-slate-700 px-1 py-1 text-center font-mono">
                      {lv}
                    </th>
                  ))}
                  <th className="border border-slate-700 px-1 py-1 text-center">X</th>
                  <th className="border border-slate-700 px-1 py-1 text-center">Y</th>
                  <th className="border border-slate-700 px-1.5 py-1 text-center whitespace-nowrap">
                    ENTRIES
                  </th>
                  <th className="border border-slate-700 px-1.5 py-1 text-right whitespace-nowrap">
                    MEAN MKS
                  </th>
                  <th className="border border-slate-700 px-1.5 py-1 text-right whitespace-nowrap">
                    MN PTS
                  </th>
                  <th className="border border-slate-700 px-1.5 py-1 text-right whitespace-nowrap">
                    DEV
                  </th>
                  <th className="border border-slate-700 px-2 py-1 text-left whitespace-nowrap">
                    {isCbc ? 'PERFORMANCE LEVEL' : 'GRADE'}
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.gradeBreakdown.map((gr) => {
                  const devF = formatSignedPts(gr.devPoints);
                  return (
                    <tr
                      key={gr.label}
                      className={
                        gr.isTotal
                          ? 'bg-[#E6F4EE] font-bold text-[#0F1F33]'
                          : 'bg-white even:bg-slate-50/50'
                      }
                    >
                      <td className="border border-slate-500 px-2 py-1 font-semibold whitespace-nowrap">
                        {gr.label}
                      </td>
                      {levels.map((lv) => (
                        <td
                          key={lv}
                          className="border border-slate-500 px-1 py-1 text-center font-mono tabular-nums"
                        >
                          {gr.counts[lv] ?? 0}
                        </td>
                      ))}
                      <td className="border border-slate-500 px-1 py-1 text-center font-mono tabular-nums">
                        {gr.xCount}
                      </td>
                      <td className="border border-slate-500 px-1 py-1 text-center font-mono tabular-nums">
                        {gr.yCount}
                      </td>
                      <td className="border border-slate-500 px-1.5 py-1 text-center font-mono tabular-nums">
                        {gr.entries}
                      </td>
                      <td className="border border-slate-500 px-1.5 py-1 text-right font-mono tabular-nums">
                        {formatNumTrim(gr.meanMarks, 2)}
                      </td>
                      <td className="border border-slate-500 px-1.5 py-1 text-right font-mono tabular-nums">
                        {formatPoints(gr.meanPoints, 4)}
                      </td>
                      <td className={`border border-slate-500 px-1.5 py-1 text-right font-mono tabular-nums ${devF.cls}`}>
                        {devF.text}
                      </td>
                      <td className="border border-slate-500 px-2 py-1 whitespace-nowrap">
                        <span
                          className={`inline-block rounded px-1.5 py-0.5 text-[8.5px] font-semibold ${bandToneClass(
                            gr.meanPoints,
                            data.system,
                          )}`}
                        >
                          {gr.levelCode} · {gr.levelLabel}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Section 2: Top Ten Students */}
        <div className="mb-4">
          <div className="border border-b-0 border-slate-700 bg-slate-100 px-2 py-1 text-center text-[10.5px] font-bold uppercase tracking-wide text-[#0F1F33]">
            2. TOP TEN STUDENTS — {systemLabel(data.system)}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse border border-slate-700 text-[9px]">
              <thead>
                <tr className="bg-white font-bold text-[#0F1F33]">
                  <th className="border border-slate-700 px-1 py-1 text-center">POS</th>
                  <th className="border border-slate-700 px-1 py-1 text-left">ADMNO</th>
                  <th className="border border-slate-700 px-1.5 py-1 text-left min-w-[115px]">NAME</th>
                  <th className="border border-slate-700 px-1 py-1 text-left">CLASS</th>
                  {isCbc && <th className="border border-slate-700 px-1 py-1 text-left">PATHWAY</th>}
                  {data.subjects.map((sub) => (
                    <th
                      key={sub}
                      title={sub}
                      className="border border-slate-700 px-1 py-1 text-left whitespace-nowrap"
                    >
                      {subjectCode(sub)}
                    </th>
                  ))}
                  <th className="border border-slate-700 px-1 py-1 text-center">SBJ</th>
                  <th className="border border-slate-700 px-1 py-1 text-right whitespace-nowrap">
                    TT MKS
                  </th>
                  <th className="border border-slate-700 px-1 py-1 text-right whitespace-nowrap">
                    MN MKS
                  </th>
                  <th className="border border-slate-700 px-1 py-1 text-center">
                    {isCbc ? 'PL' : 'GRD'}
                  </th>
                  <th className="border border-slate-700 px-1 py-1 text-right whitespace-nowrap">
                    TT PTS
                  </th>
                  <th className="border border-slate-700 px-1 py-1 text-right whitespace-nowrap">
                    MN PTS
                  </th>
                  <th className="border border-slate-700 px-1 py-1 text-right">DEV</th>
                </tr>
              </thead>
              <tbody>
                {data.topTen.length === 0 ? (
                  <tr>
                    <td
                      colSpan={11 + (isCbc ? 1 : 0) + data.subjects.length}
                      className="border border-slate-500 px-3 py-4 text-center text-xs text-slate-500"
                    >
                      No scored learners available yet.
                    </td>
                  </tr>
                ) : (
                  data.topTen.map((r, idx) => {
                    const prev =
                      data.prevLookup.get(`${r.className}|${r.student.adm}`) ||
                      data.prevLookup.get(r.student.adm);
                    const devVal =
                      r.overall !== null && prev && prev.overall !== null
                        ? r.meanPoints - prev.meanPoints
                        : null;
                    const devF = formatSignedPts(devVal);
                    return (
                      <tr
                        key={`${r.className}-${r.student.adm}`}
                        className={idx === 0 ? 'bg-[#F0FDF4]' : 'bg-white even:bg-slate-50/50'}
                      >
                        <td className="border border-slate-500 px-1 py-[3px] text-center font-mono font-bold">
                          {r.overallPos}
                        </td>
                        <td className="border border-slate-500 px-1 py-[3px] font-mono tabular-nums whitespace-nowrap">
                          {r.student.adm}
                        </td>
                        <td className="border border-slate-500 px-1.5 py-[3px] font-semibold leading-tight">
                          {r.student.name}
                        </td>
                        <td className="border border-slate-500 px-1 py-[3px] whitespace-nowrap">
                          {r.className}
                        </td>
                        {isCbc && (
                          <td className="border border-slate-500 px-1 py-[3px] uppercase leading-tight">
                            {r.pathway}
                          </td>
                        )}
                        {r.subjectMarks.map((m) => (
                          <td
                            key={m.sub}
                            className="border border-slate-500 px-1 py-[3px] font-mono tabular-nums whitespace-nowrap"
                          >
                            {m.pct === null ? null : (
                              <span className="inline-flex flex-col leading-[1.1]">
                                <span>{formatNumTrim(m.pct, 1)}</span>
                                <span className="text-[7.5px] font-medium text-slate-600">
                                  {computeGrade(Math.round(m.pct), r.system, school.gradingScale)}
                                </span>
                              </span>
                            )}
                          </td>
                        ))}
                        <td className="border border-slate-500 px-1 py-[3px] text-center font-mono">
                          {r.recorded}
                        </td>
                        <td className="border border-slate-500 px-1 py-[3px] text-right font-mono tabular-nums">
                          {formatNumTrim(r.total, 1)}
                        </td>
                        <td className="border border-slate-500 px-1 py-[3px] text-right font-mono font-semibold tabular-nums">
                          {formatNumTrim(r.overall, 2)}
                        </td>
                        <td className="border border-slate-500 px-1 py-[3px] text-center font-bold">
                          {r.grade}
                        </td>
                        <td className="border border-slate-500 px-1 py-[3px] text-right font-mono tabular-nums">
                          {r.points}
                        </td>
                        <td className="border border-slate-500 px-1 py-[3px] text-right font-mono tabular-nums">
                          {formatPoints(r.meanPoints, 4)}
                        </td>
                        <td className={`border border-slate-500 px-1 py-[3px] text-right font-mono tabular-nums ${devF.cls}`}>
                          {devF.text}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Section 3: Subject Analysis Across All Forms */}
        <div>
          <div className="border border-b-0 border-slate-700 bg-slate-100 px-2 py-1 text-center text-[10.5px] font-bold uppercase tracking-wide text-[#0F1F33]">
            3. SUBJECT ANALYSIS ACROSS ALL FORMS ({systemLabel(data.system)})
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse border border-slate-700 text-[9.5px]">
              <thead>
                <tr className="bg-white font-bold text-[#0F1F33]">
                  <th className="border border-slate-700 px-2 py-1 text-left">SUBJECT</th>
                  <th className="border border-slate-700 px-1 py-1 text-center">CODE</th>
                  {data.formLabels.map((fl) => (
                    <th key={fl} className="border border-slate-700 px-1.5 py-1 text-center whitespace-nowrap">
                      {fl}
                    </th>
                  ))}
                  <th className="border border-slate-700 px-1.5 py-1 text-center whitespace-nowrap">
                    ENTRIES
                  </th>
                  <th className="border border-slate-700 px-1.5 py-1 text-right whitespace-nowrap">
                    SCHOOL MEAN
                  </th>
                  <th className="border border-slate-700 px-1.5 py-1 text-right whitespace-nowrap">
                    MN PTS
                  </th>
                  <th className="border border-slate-700 px-1.5 py-1 text-center whitespace-nowrap">
                    {isCbc ? 'PL' : 'GRD'}
                  </th>
                  <th className="border border-slate-700 px-1.5 py-1 text-right">DEV</th>
                </tr>
              </thead>
              <tbody>
                {data.subjectByForm.map((sr) => {
                  const devF = formatSignedPts(sr.devPoints);
                  return (
                    <tr key={sr.sub} className="bg-white even:bg-slate-50/50">
                      <td className="border border-slate-500 px-2 py-1 font-medium whitespace-nowrap">
                        {sr.sub}
                      </td>
                      <td className="border border-slate-500 px-1 py-1 text-center font-mono text-[8.5px] text-slate-600">
                        {subjectCode(sr.sub)}
                      </td>
                      {data.formLabels.map((fl) => {
                        const cell = sr.byForm[fl];
                        return (
                          <td
                            key={fl}
                            className="border border-slate-500 px-1.5 py-1 text-center font-mono tabular-nums whitespace-nowrap"
                          >
                            {cell && cell.entries > 0 ? (
                              <span className="inline-flex flex-col leading-[1.15]">
                                <span className="font-semibold">
                                  {formatNumTrim(cell.meanMarks, 1)}%
                                </span>
                                <span className="text-[8px] text-slate-600">
                                  {formatPoints(cell.meanPoints, 2)} ({cell.levelCode}) · n={cell.entries}
                                </span>
                              </span>
                            ) : (
                              '—'
                            )}
                          </td>
                        );
                      })}
                      <td className="border border-slate-500 px-1.5 py-1 text-center font-mono tabular-nums">
                        {sr.schoolEntries}
                      </td>
                      <td className="border border-slate-500 px-1.5 py-1 text-right font-mono font-bold tabular-nums">
                        {sr.schoolMeanMarks === null ? '—' : `${formatNumTrim(sr.schoolMeanMarks, 2)}%`}
                      </td>
                      <td className="border border-slate-500 px-1.5 py-1 text-right font-mono font-bold tabular-nums">
                        {formatPoints(sr.schoolMeanPoints, 4)}
                      </td>
                      <td className="border border-slate-500 px-1.5 py-1 text-center">
                        <span
                          className={`inline-block rounded px-1.5 py-0.5 text-[8.5px] font-bold ${bandToneClass(
                            sr.schoolMeanPoints,
                            data.system,
                          )}`}
                        >
                          {sr.schoolLevelCode}
                        </span>
                      </td>
                      <td className={`border border-slate-500 px-1.5 py-1 text-right font-mono tabular-nums ${devF.cls}`}>
                        {devF.text}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* SHEET 2: Most Improving Student (Marks Per Paper) + Subject Analysis by Class & End of Term */}
      <section className="print-sheet print-page-break rounded-lg border border-slate-300 bg-white p-5 text-slate-900">
        <div className="mb-3 flex items-center justify-between border-b-2 border-[#0F6B46] pb-1.5">
          <h2 className="text-sm font-bold uppercase tracking-wide text-[#0F6B46]">
            {school.profile.name || school.name} — Release Merit Report ({systemLabel(data.system)})
          </h2>
          <span className="font-mono text-[10px] text-slate-600">{reportRef}</span>
        </div>

        {/* Section 4: Most Improving Student with Marks Per Paper */}
        <div className="mb-5">
          <div className="border border-b-0 border-slate-700 bg-[#0F6B46] px-2.5 py-1 text-center text-[10.5px] font-bold uppercase tracking-wide text-white">
            4. {hasBaseline ? 'MOST IMPROVING STUDENT — MARKS PER PAPER' : 'TOP LEARNER — MARKS PER PAPER'}
          </div>
          {!mostImp ? (
            <div className="border border-slate-700 px-4 py-6 text-center text-xs text-slate-500">
              No learner marks available yet.
            </div>
          ) : (
            <div className="border border-slate-700 bg-white">
              {/* Highlighted Student Banner */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-500 bg-[#F0FDF4] px-3 py-2.5">
                <div>
                  <p className="text-sm font-bold text-[#0F1F33]">
                    {mostImp.row.student.name}{' '}
                    <span className="font-mono text-xs font-medium text-slate-600">
                      (ADM {mostImp.row.student.adm})
                    </span>
                  </p>
                  <p className="text-[11px] text-slate-700">
                    Class: <strong>{mostImp.row.className}</strong>
                    {isCbc ? (
                      <>
                        {' '}
                        · Pathway: <strong>{mostImp.row.pathway}</strong>
                      </>
                    ) : null}{' '}
                    · Overall Pos: <strong>#{mostImp.row.overallPos}</strong>
                    {hasBaseline && mostImp.prevExamLabel ? (
                      <>
                        {' '}
                        · Compared vs: <strong>{mostImp.prevExamLabel}</strong>
                      </>
                    ) : null}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-right font-mono tabular-nums">
                  {hasBaseline && mostImp.prevRow && (
                    <div>
                      <p className="font-sans text-[9px] font-bold uppercase text-slate-500">
                        Previous
                      </p>
                      <p className="text-xs font-semibold text-slate-700">
                        {formatNumTrim(mostImp.prevRow.overall, 2)}% ({formatPoints(mostImp.prevMeanPts, 4)} pts)
                      </p>
                    </div>
                  )}
                  <div>
                    <p className="font-sans text-[9px] font-bold uppercase text-slate-500">Current</p>
                    <p className="text-xs font-bold text-[#0F1F33]">
                      {formatNumTrim(mostImp.row.overall, 2)}% ({formatPoints(mostImp.currMeanPts, 4)} pts · {mostImp.row.grade})
                    </p>
                  </div>
                  {hasBaseline && (
                    <div className="rounded border border-emerald-400 bg-emerald-100 px-2.5 py-1 text-center">
                      <p className="font-sans text-[8.5px] font-bold uppercase text-emerald-900">
                        Improvement
                      </p>
                      <p className="text-xs font-bold text-emerald-900">
                        {formatSignedPts(mostImp.ptsGain).text} pts / {formatSignedNum(mostImp.marksGain, '%').text}
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* Marks Per Paper Table */}
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-[10px]">
                  <thead>
                    <tr className="bg-slate-100 font-bold text-[#0F1F33]">
                      <th className="border-b border-r border-slate-500 px-2 py-1.5 text-left">
                        SUBJECT / PAPER
                      </th>
                      <th className="border-b border-r border-slate-500 px-1.5 py-1.5 text-center">
                        CODE
                      </th>
                      {hasBaseline && (
                        <>
                          <th className="border-b border-r border-slate-500 px-2 py-1.5 text-right whitespace-nowrap">
                            PREV MARK (%)
                          </th>
                          <th className="border-b border-r border-slate-500 px-1.5 py-1.5 text-center whitespace-nowrap">
                            PREV {isCbc ? 'PL' : 'GRD'}
                          </th>
                        </>
                      )}
                      <th className="border-b border-r border-slate-500 px-2 py-1.5 text-right whitespace-nowrap">
                        CURR MARK (%)
                      </th>
                      <th className="border-b border-r border-slate-500 px-1.5 py-1.5 text-center whitespace-nowrap">
                        CURR {isCbc ? 'PL' : 'GRD'}
                      </th>
                      {hasBaseline && (
                        <>
                          <th className="border-b border-r border-slate-500 px-2 py-1.5 text-right whitespace-nowrap">
                            MARK CHANGE
                          </th>
                          <th className="border-b border-r border-slate-500 px-2 py-1.5 text-right whitespace-nowrap">
                            PTS CHANGE
                          </th>
                        </>
                      )}
                      <th className="border-b border-slate-500 px-2 py-1.5 text-left">
                        PERFORMANCE / TREND
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {mostImp.papers.map((p) => {
                      const pctDelta = formatSignedNum(p.pctChange, '%');
                      const ptsDelta = formatSignedPts(p.ptsChange, 0);
                      const trendText =
                        p.pctChange === null
                          ? subjectComment(p.currPct)
                          : p.pctChange > 0
                            ? 'Improved'
                            : p.pctChange === 0
                              ? 'Maintained'
                              : 'Declined — revise';
                      const trendCls =
                        p.pctChange === null
                          ? 'text-slate-600'
                          : p.pctChange > 0
                            ? 'bg-[#DCFCE7] text-[#14532D]'
                            : p.pctChange === 0
                              ? 'bg-[#FEF08A] text-[#1E293B]'
                              : 'bg-[#E5E7EB] text-[#374151]';
                      return (
                        <tr key={p.sub} className="bg-white even:bg-slate-50/50">
                          <td className="border-b border-r border-slate-300 px-2 py-1 font-medium">
                            {p.sub}
                          </td>
                          <td className="border-b border-r border-slate-300 px-1.5 py-1 text-center font-mono text-[9px] text-slate-600">
                            {subjectCode(p.sub)}
                          </td>
                          {hasBaseline && (
                            <>
                              <td className="border-b border-r border-slate-300 px-2 py-1 text-right font-mono tabular-nums">
                                {p.prevPct === null ? '—' : formatNumTrim(p.prevPct, 1)}
                              </td>
                              <td className="border-b border-r border-slate-300 px-1.5 py-1 text-center font-semibold">
                                {p.prevGrade}
                              </td>
                            </>
                          )}
                          <td className="border-b border-r border-slate-300 px-2 py-1 text-right font-mono font-bold tabular-nums">
                            {p.currPct === null ? '—' : formatNumTrim(p.currPct, 1)}
                          </td>
                          <td className="border-b border-r border-slate-300 px-1.5 py-1 text-center font-bold text-[#0F6B46]">
                            {p.currGrade}
                          </td>
                          {hasBaseline && (
                            <>
                              <td className={`border-b border-r border-slate-300 px-2 py-1 text-right font-mono tabular-nums ${pctDelta.cls}`}>
                                {pctDelta.text}
                              </td>
                              <td className={`border-b border-r border-slate-300 px-2 py-1 text-right font-mono tabular-nums ${ptsDelta.cls}`}>
                                {ptsDelta.text}
                              </td>
                            </>
                          )}
                          <td className="border-b border-slate-300 px-2 py-1">
                            <span className={`inline-block rounded px-1.5 py-0.5 text-[9px] font-semibold ${trendCls}`}>
                              {trendText}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Runners-Up Strip */}
              {hasBaseline && data.mostImprovedRunnersUp.length > 0 && (
                <div className="border-t border-slate-500 bg-slate-50 px-3 py-2">
                  <p className="mb-1 text-[9.5px] font-bold uppercase tracking-wide text-slate-600">
                    Next Most Improved Learners
                  </p>
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                    {data.mostImprovedRunnersUp.map((ru, idx) => (
                      <div
                        key={`${ru.row.className}-${ru.row.student.adm}`}
                        className="flex items-center justify-between rounded border border-slate-300 bg-white px-2 py-1 text-[9.5px]"
                      >
                        <div className="min-w-0 pr-2">
                          <p className="truncate font-semibold text-[#0F1F33]">
                            #{idx + 2} {ru.row.student.name}
                          </p>
                          <p className="text-[8.5px] text-slate-500">
                            {ru.row.className} · ADM {ru.row.student.adm}
                          </p>
                        </div>
                        <span className="shrink-0 font-mono font-bold text-emerald-700 tabular-nums">
                          {formatSignedPts(ru.ptsGain).text} pts
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {!hasBaseline && (
                <p className="border-t border-slate-300 bg-amber-50 px-3 py-1.5 text-[9.5px] text-amber-900">
                  Note: Only one assessment is currently recorded. Record a second assessment to compute automatic gain &amp; most-improved comparisons.
                </p>
              )}
            </div>
          )}
        </div>

        {/* Section 5: Subject Analysis Matrix — All Classes + End of Term */}
        <div>
          <div className="border border-b-0 border-slate-700 bg-slate-100 px-2 py-1 text-center text-[10.5px] font-bold uppercase tracking-wide text-[#0F1F33]">
            5. SUBJECT ANALYSIS BY CLASS &amp; END OF TERM ({termLabel} · {systemLabel(data.system)})
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse border border-slate-700 text-[9px]">
              <thead>
                <tr className="bg-white font-bold text-[#0F1F33]">
                  <th rowSpan={2} className="border border-slate-700 px-2 py-1 text-left align-bottom">
                    SUBJECT
                  </th>
                  {data.classNames.map((cn) => (
                    <th
                      key={cn}
                      colSpan={2}
                      className="border border-slate-700 px-1 py-1 text-center whitespace-nowrap"
                    >
                      {cn}
                    </th>
                  ))}
                  <th
                    colSpan={4}
                    className="border border-slate-700 bg-[#E6F4EE] px-1.5 py-1 text-center text-[#0F6B46] whitespace-nowrap"
                  >
                    END OF TERM ({data.termExams.length > 1 ? `${data.termExams.length} Exams` : termLabel})
                  </th>
                </tr>
                <tr className="bg-slate-50 text-[8px] font-bold text-slate-700">
                  {data.classNames.map((cn) => (
                    <React.Fragment key={`${cn}-sub`}>
                      <th className="border border-slate-600 px-1 py-0.5 text-center">ENT</th>
                      <th className="border border-slate-600 px-1 py-0.5 text-center">MEAN / PTS</th>
                    </React.Fragment>
                  ))}
                  <th className="border border-slate-600 bg-[#F0FDF4] px-1 py-0.5 text-center">ENT</th>
                  <th className="border border-slate-600 bg-[#F0FDF4] px-1 py-0.5 text-right">MEAN %</th>
                  <th className="border border-slate-600 bg-[#F0FDF4] px-1 py-0.5 text-right">MN PTS</th>
                  <th className="border border-slate-600 bg-[#F0FDF4] px-1 py-0.5 text-center">
                    {isCbc ? 'PL / DEV' : 'GRD / DEV'}
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.subjectByClassTerm.map((row) => {
                  const devF = formatSignedPts(row.endOfTermDevPoints);
                  return (
                    <tr key={row.sub} className="bg-white even:bg-slate-50/50">
                      <td className="border border-slate-500 px-2 py-1 font-medium whitespace-nowrap">
                        {row.sub}
                      </td>
                      {data.classNames.map((cn) => {
                        const cell = row.byClass[cn];
                        return (
                          <React.Fragment key={`${row.sub}-${cn}`}>
                            <td className="border border-slate-500 px-1 py-1 text-center font-mono tabular-nums text-slate-600">
                              {cell?.entries ?? 0}
                            </td>
                            <td className="border border-slate-500 px-1 py-1 text-center font-mono tabular-nums whitespace-nowrap">
                              {cell && cell.entries > 0 ? (
                                <span className="inline-flex flex-col leading-[1.1]">
                                  <span className="font-semibold">
                                    {formatNumTrim(cell.meanMarks, 1)}
                                  </span>
                                  <span className="text-[7.5px] text-slate-600">
                                    {formatPoints(cell.meanPoints, 2)} ({cell.levelCode})
                                  </span>
                                </span>
                              ) : (
                                '—'
                              )}
                            </td>
                          </React.Fragment>
                        );
                      })}
                      <td className="border border-slate-500 bg-[#F0FDF4]/60 px-1 py-1 text-center font-mono font-semibold tabular-nums">
                        {row.endOfTermEntries}
                      </td>
                      <td className="border border-slate-500 bg-[#F0FDF4]/60 px-1 py-1 text-right font-mono font-bold tabular-nums">
                        {row.endOfTermMeanMarks === null ? '—' : formatNumTrim(row.endOfTermMeanMarks, 1)}
                      </td>
                      <td className="border border-slate-500 bg-[#F0FDF4]/60 px-1 py-1 text-right font-mono font-bold tabular-nums">
                        {formatPoints(row.endOfTermMeanPoints, 4)}
                      </td>
                      <td className="border border-slate-500 bg-[#F0FDF4]/60 px-1 py-1 text-center font-mono tabular-nums whitespace-nowrap">
                        <span className="font-bold text-[#0F6B46]">{row.endOfTermLevelCode}</span>
                        {devF.text !== '—' && (
                          <span className={`ml-1 text-[8px] ${devF.cls}`}>{devF.text}</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-slate-100 font-bold text-[#0F1F33]">
                  <td className="border border-slate-700 px-2 py-1 uppercase">Overall Mean</td>
                  {data.classNames.map((cn) => {
                    const cRows = data.rows.filter((r) => r.className === cn);
                    const cScored = cRows.filter((r) => r.overall !== null);
                    const cMean = cScored.length
                      ? cScored.reduce((a, r) => a + (r.overall || 0), 0) / cScored.length
                      : null;
                    const cPts = cScored.length
                      ? cScored.reduce((a, r) => a + r.meanPoints, 0) / cScored.length
                      : null;
                    return (
                      <React.Fragment key={`${cn}-tot`}>
                        <td className="border border-slate-700 px-1 py-1 text-center font-mono tabular-nums">
                          {cScored.length}
                        </td>
                        <td className="border border-slate-700 px-1 py-1 text-center font-mono tabular-nums whitespace-nowrap">
                          {cMean === null ? (
                            '—'
                          ) : (
                            <span className="inline-flex flex-col leading-[1.1]">
                              <span>{formatNumTrim(cMean, 1)}</span>
                              <span className="text-[7.5px] text-[#0F6B46]">
                                {formatPoints(cPts, 2)} ({cPts === null ? '—' : computeLevelFromMeanPoints(cPts, data.system)})
                              </span>
                            </span>
                          )}
                        </td>
                      </React.Fragment>
                    );
                  })}
                  <td className="border border-slate-700 bg-[#E6F4EE] px-1 py-1 text-center font-mono tabular-nums">
                    {data.scoredStudents}
                  </td>
                  <td className="border border-slate-700 bg-[#E6F4EE] px-1 py-1 text-right font-mono tabular-nums">
                    {data.schoolMeanMarks === null ? '—' : formatNumTrim(data.schoolMeanMarks, 1)}
                  </td>
                  <td className="border border-slate-700 bg-[#E6F4EE] px-1 py-1 text-right font-mono tabular-nums">
                    {formatPoints(data.schoolMeanPoints, 4)}
                  </td>
                  <td className="border border-slate-700 bg-[#E6F4EE] px-1 py-1 text-center font-mono whitespace-nowrap">
                    <span className="text-[#0F6B46]">{data.schoolLevelCode}</span>
                    {schoolDevFmt.text !== '—' && (
                      <span className={`ml-1 text-[8px] ${schoolDevFmt.cls}`}>{schoolDevFmt.text}</span>
                    )}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
          {data.termExams.length > 0 && (
            <p className="mt-1.5 text-[9px] text-slate-600">
              End of Term column combines: <strong>{data.termExams.join(', ')}</strong>.
            </p>
          )}
        </div>
      </section>

      {/* SHEET 3: Enhanced Official Merit List Broadsheet (Sample Layout + Extra Release Columns) */}
      <section className="print-sheet rounded-lg border border-slate-300 bg-white p-5 text-slate-900">
        <SchoolCrestHeader school={school} />

        <div className="w-full overflow-x-auto">
          <table className="w-full border-collapse border border-slate-700 text-[8.5px]">
            <thead>
              <tr className="bg-white text-[#0F1F33]">
                <th
                  colSpan={enhancedTotalCols}
                  className="border border-slate-700 px-2 py-1 text-center text-[10px] font-bold uppercase tracking-wide"
                >
                  6. ENHANCED RELEASE MERIT LIST — {systemLabel(data.system)} — {modeLabel} ({termLabel})
                </th>
              </tr>
              <tr className="bg-slate-100 font-bold text-[#0F1F33]">
                <th className="border border-slate-700 px-1 py-1 text-left whitespace-nowrap">ADMNO</th>
                <th className="border border-slate-700 px-1 py-1 text-left min-w-[110px]">NAME</th>
                <th className="border border-slate-700 px-1 py-1 text-left whitespace-nowrap">STR</th>
                {isCbc && (
                  <th className="border border-slate-700 px-1 py-1 text-left whitespace-nowrap">
                    PATHWAY
                  </th>
                )}
                {data.subjects.map((sub) => (
                  <th
                    key={sub}
                    title={sub}
                    className="border border-slate-700 px-1 py-1 text-left whitespace-nowrap"
                  >
                    {subjectCode(sub)}
                  </th>
                ))}
                <th className="border border-slate-700 px-1 py-1 text-center whitespace-nowrap">SBJ</th>
                <th className="border border-slate-700 px-1 py-1 text-left whitespace-nowrap">TT MKS</th>
                <th className="border border-slate-700 px-1 py-1 text-left whitespace-nowrap">MN MKS</th>
                <th className="border border-slate-700 px-1 py-1 text-left whitespace-nowrap">
                  {isCbc ? 'PL' : 'GRD'}
                </th>
                <th className="border border-slate-700 px-1 py-1 text-left whitespace-nowrap">TT PTS</th>
                <th className="border border-slate-700 px-1 py-1 text-left whitespace-nowrap">MN PTS</th>
                <th className="border border-slate-700 px-1 py-1 text-left whitespace-nowrap">PREV PTS</th>
                <th className="border border-slate-700 px-1 py-1 text-left whitespace-nowrap">DEV</th>
                <th className="border border-slate-700 px-1 py-1 text-left whitespace-nowrap">STR POS</th>
                <th className="border border-slate-700 px-1 py-1 text-left whitespace-nowrap">OVR POS</th>
                {isCbc && (
                  <>
                    <th className="border border-slate-700 px-1 py-1 text-left whitespace-nowrap">PTH POS</th>
                    <th className="border border-slate-700 px-1 py-1 text-left whitespace-nowrap">
                      STR PTH POS
                    </th>
                  </>
                )}
                <th className="border border-slate-700 px-1 py-1 text-left whitespace-nowrap">REMARK</th>
                <th className="border border-slate-700 px-1 py-1 text-center whitespace-nowrap">STATUS</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={enhancedTotalCols}
                    className="border border-slate-400 px-3 py-6 text-center text-xs text-slate-500"
                  >
                    No learners found for this curriculum system.
                  </td>
                </tr>
              ) : (
                data.rows.map((r) => {
                  const prev =
                    data.prevLookup.get(`${r.className}|${r.student.adm}`) ||
                    data.prevLookup.get(r.student.adm);
                  const prevPts = prev && prev.overall !== null ? prev.meanPoints : null;
                  const devVal =
                    r.overall !== null && prevPts !== null ? r.meanPoints - prevPts : null;
                  const devF = formatSignedPts(devVal);
                  const isInc =
                    r.recorded > 0 && r.expectedSubjects >= 2 && r.recorded < r.expectedSubjects;
                  const isAbsent = r.recorded === 0;
                  return (
                    <tr
                      key={`${r.className}-${r.student.adm}`}
                      className="bg-white even:bg-slate-50/50"
                    >
                      <td className="border border-slate-500 px-1 py-[3px] font-mono tabular-nums whitespace-nowrap align-top">
                        {r.student.adm}
                      </td>
                      <td className="border border-slate-500 px-1 py-[3px] font-medium align-top leading-tight">
                        {r.student.name}
                      </td>
                      <td className="border border-slate-500 px-1 py-[3px] whitespace-nowrap align-top">
                        {r.streamName}
                      </td>
                      {isCbc && (
                        <td className="border border-slate-500 px-1 py-[3px] uppercase align-top leading-tight">
                          {r.pathway}
                        </td>
                      )}
                      {r.subjectMarks.map((m) => (
                        <td
                          key={m.sub}
                          className="border border-slate-500 px-1 py-[3px] font-mono tabular-nums align-top whitespace-nowrap"
                        >
                          {m.pct === null ? null : (
                            <span className="inline-flex flex-col leading-[1.1]">
                              <span>{formatNumTrim(m.pct, 1)}</span>
                              <span className="text-[7.5px] font-medium text-slate-600">
                                {computeGrade(Math.round(m.pct), r.system, school.gradingScale)}
                              </span>
                            </span>
                          )}
                        </td>
                      ))}
                      <td className="border border-slate-500 px-1 py-[3px] text-center font-mono tabular-nums align-top">
                        {r.recorded}
                      </td>
                      <td className="border border-slate-500 px-1 py-[3px] font-mono tabular-nums align-top whitespace-nowrap">
                        {isAbsent ? '—' : formatNumTrim(r.total, 1)}
                      </td>
                      <td className="border border-slate-500 px-1 py-[3px] font-mono tabular-nums align-top whitespace-nowrap">
                        {r.overall === null ? '—' : formatNumTrim(r.overall, 2)}
                      </td>
                      <td className="border border-slate-500 px-1 py-[3px] font-bold align-top whitespace-nowrap">
                        {r.grade}
                      </td>
                      <td className="border border-slate-500 px-1 py-[3px] font-mono tabular-nums align-top whitespace-nowrap">
                        {isAbsent ? '—' : r.points}
                      </td>
                      <td className="border border-slate-500 px-1 py-[3px] font-mono tabular-nums align-top whitespace-nowrap">
                        {isAbsent ? '—' : formatPoints(r.meanPoints, 4)}
                      </td>
                      <td className="border border-slate-500 px-1 py-[3px] font-mono tabular-nums text-slate-600 align-top whitespace-nowrap">
                        {prevPts === null ? '—' : formatPoints(prevPts, 4)}
                      </td>
                      <td
                        className={`border border-slate-500 px-1 py-[3px] font-mono tabular-nums align-top whitespace-nowrap ${devF.cls}`}
                      >
                        {devF.text}
                      </td>
                      <td className="border border-slate-500 px-1 py-[3px] font-mono tabular-nums align-top whitespace-nowrap">
                        {r.streamPos}
                      </td>
                      <td className="border border-slate-500 px-1 py-[3px] font-mono font-semibold tabular-nums align-top whitespace-nowrap">
                        {r.overallPos}
                      </td>
                      {isCbc && (
                        <>
                          <td className="border border-slate-500 px-1 py-[3px] font-mono tabular-nums align-top whitespace-nowrap">
                            {r.pathwayPos}
                          </td>
                          <td className="border border-slate-500 px-1 py-[3px] font-mono tabular-nums align-top whitespace-nowrap">
                            {r.streamPathwayPos}
                          </td>
                        </>
                      )}
                      <td className="border border-slate-500 px-1 py-[3px] align-top whitespace-nowrap">
                        <span
                          className={`inline-block rounded px-1 py-[1px] text-[7.5px] font-semibold ${bandToneClass(
                            isAbsent ? null : r.meanPoints,
                            data.system,
                          )}`}
                        >
                          {bandShortLabel(isAbsent ? null : r.meanPoints, data.system)}
                        </span>
                      </td>
                      <td
                        className={`border border-slate-500 px-1 py-[3px] text-center align-top whitespace-nowrap font-semibold ${
                          isAbsent
                            ? 'text-slate-500'
                            : isInc
                              ? 'text-amber-800'
                              : 'text-emerald-800'
                        }`}
                      >
                        {isAbsent
                          ? 'Absent'
                          : isInc
                            ? `Inc (${r.recorded}/${r.expectedSubjects})`
                            : 'Complete'}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            {data.rows.length > 0 && (
              <tfoot>
                <tr className="bg-slate-100 font-bold text-[#0F1F33]">
                  <td
                    colSpan={isCbc ? 4 : 3}
                    className="border border-slate-700 px-1 py-1 text-left uppercase"
                  >
                    Mean / Summary
                  </td>
                  {subjFooterStats.map((st) => (
                    <td
                      key={st.sub}
                      className="border border-slate-700 px-1 py-1 font-mono tabular-nums whitespace-nowrap"
                    >
                      {st.mean === null ? (
                        '—'
                      ) : (
                        <span className="inline-flex flex-col leading-[1.1]">
                          <span>{formatNumTrim(st.mean, 1)}</span>
                          <span className="text-[7.5px] font-semibold text-[#0F6B46]">
                            {st.meanPts === null
                              ? ''
                              : computeLevelFromMeanPoints(st.meanPts, data.system)}
                          </span>
                        </span>
                      )}
                    </td>
                  ))}
                  <td className="border border-slate-700 px-1 py-1 text-center font-mono">
                    {data.scoredStudents}
                  </td>
                  <td className="border border-slate-700 px-1 py-1 font-mono tabular-nums">
                    {totalMksMean === null ? '—' : formatNumTrim(totalMksMean, 1)}
                  </td>
                  <td className="border border-slate-700 px-1 py-1 font-mono tabular-nums">
                    {data.schoolMeanMarks === null ? '—' : formatNumTrim(data.schoolMeanMarks, 2)}
                  </td>
                  <td className="border border-slate-700 px-1 py-1">{data.schoolLevelCode}</td>
                  <td className="border border-slate-700 px-1 py-1 font-mono tabular-nums">
                    {totalPtsMean === null ? '—' : formatNumTrim(totalPtsMean, 1)}
                  </td>
                  <td className="border border-slate-700 px-1 py-1 font-mono tabular-nums">
                    {formatPoints(data.schoolMeanPoints, 4)}
                  </td>
                  <td
                    colSpan={isCbc ? 8 : 6}
                    className={`border border-slate-700 px-1.5 py-1 font-mono text-[8.5px] ${schoolDevFmt.cls}`}
                  >
                    {data.prevExamLabel
                      ? `School Mean Dev vs ${data.prevExamLabel}: ${schoolDevFmt.text}`
                      : `${data.scoredStudents}/${data.totalStudents} scored`}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>

        {hasIncomplete && (
          <p className="mt-1.5 text-[9.5px] text-slate-600">
            Note: Learners with fewer than {data.rows[0]?.expectedSubjects} recorded subjects are ranked after complete entries{isCbc ? ' and assigned BE2 pending completion' : ''}.
          </p>
        )}

        <div className="mt-8 grid grid-cols-2 gap-6 text-center text-xs sm:grid-cols-4">
          <div className="border-t border-slate-600 pt-1.5">
            <p className="font-semibold">Class Teacher</p>
            <p className="text-[10px] text-slate-500">Signature &amp; Date</p>
          </div>
          <div className="border-t border-slate-600 pt-1.5">
            <p className="font-semibold">Head of Department</p>
            <p className="text-[10px] text-slate-500">Verification &amp; Date</p>
          </div>
          <div className="border-t border-slate-600 pt-1.5">
            <p className="font-semibold">Head of Examination</p>
            <p className="text-[10px] text-slate-500">
              {preparedByName} ({preparedByRole})
            </p>
          </div>
          <div className="border-t border-slate-600 pt-1.5">
            <p className="font-semibold">Principal</p>
            <p className="text-[10px] text-slate-500">Signature &amp; School Stamp</p>
          </div>
        </div>
      </section>
    </div>
  );
}

export function ReleaseMeritReportDocument({
  school,
  classNames,
  examNames,
  modeLabel,
  termLabel,
  preparedByName,
  preparedByRole,
  released = false,
  releasedAt = new Date().toISOString(),
}: {
  school: SchoolData;
  classNames?: string[];
  examNames: string[];
  modeLabel: string;
  termLabel?: string;
  preparedByName: string;
  preparedByRole: string;
  released?: boolean;
  releasedAt?: string;
}) {
  const allTargetClasses =
    classNames && classNames.length > 0 ? classNames : Object.keys(school.classes || {});
  const cbcClasses = allTargetClasses.filter((cn) => school.classes[cn]?.system === 'CBC');
  const s844Classes = allTargetClasses.filter((cn) => school.classes[cn]?.system === '844');
  const resolvedTerm =
    termLabel ||
    school.exams.find((e) => examNames.includes(e.name))?.term ||
    school.profile.term ||
    'Current Term';

  const sections: ReleaseMeritReportData[] = [];
  if (cbcClasses.length > 0) {
    sections.push(
      computeReleaseMeritReportData(school, 'CBC', cbcClasses, examNames, resolvedTerm),
    );
  }
  if (s844Classes.length > 0) {
    sections.push(
      computeReleaseMeritReportData(school, '844', s844Classes, examNames, resolvedTerm),
    );
  }

  if (sections.length === 0) {
    return (
      <div className="print-sheet rounded-lg border border-slate-300 bg-white p-8 text-center text-sm text-slate-600">
        No classes or learners found for the Release Merit Report.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {sections.map((data, idx) => (
        <ReleaseMeritSystemSection
          key={data.system}
          school={school}
          data={data}
          modeLabel={modeLabel}
          termLabel={resolvedTerm}
          preparedByName={preparedByName}
          preparedByRole={preparedByRole}
          released={released}
          releasedAt={releasedAt}
          isLast={idx === sections.length - 1}
        />
      ))}
    </div>
  );
}

export function FeeReceiptDocument({
  school,
  payment,
}: {
  school: SchoolData;
  payment: FeePayment;
}) {
  return (
    <div className="print-sheet mx-auto max-w-lg rounded-lg border border-slate-300 bg-white p-6 text-slate-900">
      <DocHeader
        school={school}
        title="Official Fee Receipt"
        subtitle={`Ref: ${payment.ref || payment.id} · ${payment.date}`}
      />
      <dl className="space-y-2 text-sm">
        <div className="flex justify-between border-b border-slate-100 py-1.5">
          <dt className="text-slate-500">Learner Name</dt>
          <dd className="font-semibold">{payment.name}</dd>
        </div>
        <div className="flex justify-between border-b border-slate-100 py-1.5">
          <dt className="text-slate-500">Admission No</dt>
          <dd className="font-mono tabular-nums">{payment.adm}</dd>
        </div>
        <div className="flex justify-between border-b border-slate-100 py-1.5">
          <dt className="text-slate-500">Class</dt>
          <dd>{payment.className}</dd>
        </div>
        <div className="flex justify-between border-b border-slate-100 py-1.5">
          <dt className="text-slate-500">Payment Method</dt>
          <dd>{payment.method}</dd>
        </div>
        <div className="flex justify-between pt-2 text-base font-bold">
          <dt>Amount Paid</dt>
          <dd className="font-mono tabular-nums">KSh {payment.amount.toLocaleString('en-KE')}</dd>
        </div>
      </dl>
      <div className="mt-10 flex justify-between text-xs">
        <span className="border-t border-slate-500 pt-1">Bursar Signature</span>
        <span className="border-t border-slate-500 pt-1">School Stamp</span>
      </div>
    </div>
  );
}

export function PayslipDocument({
  school,
  record,
}: {
  school: SchoolData;
  record: PayrollRecord;
}) {
  return (
    <div className="print-sheet mx-auto max-w-lg rounded-lg border border-slate-300 bg-white p-6 text-slate-900">
      <DocHeader school={school} title="Staff Payslip" subtitle={`Month: ${record.month}`} />
      <dl className="space-y-2 text-sm">
        <div className="flex justify-between border-b border-slate-100 py-1.5">
          <dt className="text-slate-500">Staff Member</dt>
          <dd className="font-semibold">{record.staffName}</dd>
        </div>
        <div className="flex justify-between border-b border-slate-100 py-1.5">
          <dt className="text-slate-500">Email</dt>
          <dd>{record.staffEmail}</dd>
        </div>
        <div className="flex justify-between border-b border-slate-100 py-1.5">
          <dt className="text-slate-500">Gross Salary</dt>
          <dd className="font-mono tabular-nums">KSh {record.gross.toLocaleString('en-KE')}</dd>
        </div>
        <div className="flex justify-between border-b border-slate-100 py-1.5">
          <dt className="text-slate-500">Deductions</dt>
          <dd className="font-mono tabular-nums">
            KSh {record.deductions.toLocaleString('en-KE')}
          </dd>
        </div>
        <div className="flex justify-between pt-2 text-base font-bold">
          <dt>Net Pay</dt>
          <dd className="font-mono tabular-nums">KSh {record.net.toLocaleString('en-KE')}</dd>
        </div>
      </dl>
    </div>
  );
}

export function CertificateDocument({
  school,
  studentName,
  adm,
  className,
  title,
  reason,
  date,
}: {
  school: SchoolData;
  studentName: string;
  adm: string;
  className: string;
  title: string;
  reason: string;
  date: string;
}) {
  return (
    <div className="print-sheet mx-auto max-w-3xl rounded-lg border-4 border-double border-[#0F1F33] bg-white px-8 py-14 text-center text-slate-900">
      <h1 className="text-2xl font-bold uppercase tracking-wider text-[#0F1F33]">
        {school.profile.name || school.name}
      </h1>
      <h2 className="mt-4 text-lg font-semibold text-[#0F627A]">{title}</h2>
      <p className="mt-8 text-sm text-slate-600">This certificate is proudly presented to</p>
      <p className="mt-3 text-3xl font-bold text-[#0F1F33]">{studentName}</p>
      <p className="mt-2 font-mono text-xs text-slate-600">
        Admission No: {adm} · Class: {className}
      </p>
      <p className="mx-auto mt-6 max-w-lg text-sm font-medium leading-relaxed text-slate-800">
        {reason}
      </p>
      <p className="mt-8 text-xs text-slate-500">{date}</p>
      <div className="mt-12 flex justify-center gap-16 text-xs">
        <span className="border-t border-slate-500 px-6 pt-1.5">Head of School</span>
        <span className="border-t border-slate-500 px-6 pt-1.5">Class Teacher</span>
      </div>
    </div>
  );
}

export function SchemePrintDocument({
  school,
  entries,
}: {
  school: SchoolData;
  entries: SchemeEntry[];
}) {
  const first = entries[0];
  return (
    <div className="print-sheet rounded-lg border border-slate-300 bg-white p-5 text-slate-900">
      <DocHeader
        school={school}
        title="Scheme of Work"
        subtitle={`${first.className} · ${first.subject} · ${first.teacherName} · ${first.year}`}
      />
      <table className="w-full border-collapse text-[10px]">
        <thead>
          <tr className="bg-slate-100">
            {[
              'Term',
              'Week',
              'Lessons',
              'Strand',
              'Sub-strand',
              'Outcomes',
              'Activities',
              'Inquiry',
              'Resources',
              'Assessment',
              'Remarks',
            ].map((h) => (
              <th key={h} className="border border-slate-300 px-1.5 py-1.5 text-left">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {entries.map((e) => (
            <tr key={e.id}>
              {[
                e.term,
                e.week,
                e.lessons,
                e.topic,
                e.subtopic,
                e.outcomes,
                e.activities,
                e.inquiry,
                e.resources,
                e.assessment,
                e.remarks,
              ].map((val, i) => (
                <td
                  key={i}
                  className="border border-slate-300 px-1.5 py-1 align-top whitespace-pre-wrap"
                >
                  {val || '—'}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-8 grid grid-cols-3 gap-6 text-center text-xs">
        <div className="border-t border-slate-500 pt-1.5">Teacher Signature</div>
        <div className="border-t border-slate-500 pt-1.5">HOD Verification</div>
        <div className="border-t border-slate-500 pt-1.5">Date</div>
      </div>
    </div>
  );
}

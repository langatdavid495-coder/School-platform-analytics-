import React from 'react';
import {
  automaticRemark,
  computeGrade,
  computeLearnerExamAverage,
  computeLearnerFeeBalance,
  ComputedLearnerRow,
  gradingBandKey,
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

  return (
    <article className="print-sheet print-page-break mb-6 rounded-lg border border-slate-300 bg-white p-6 text-slate-900">
      <DocHeader
        school={school}
        title="Official Learner Academic Report Form"
        subtitle={`${row.className} · ${systemLabel(row.system)} · ${modeLabel}`}
      />

      {/* Learner Profile Grid */}
      <div className="mb-3 grid grid-cols-2 gap-x-5 gap-y-1.5 rounded-md border border-slate-200 bg-slate-50 p-3 text-xs sm:grid-cols-3">
        <div>
          <span className="text-slate-500">Learner:</span>{' '}
          <strong className="font-semibold">{row.student.name}</strong>
        </div>
        <div>
          <span className="text-slate-500">Admission No:</span>{' '}
          <strong className="font-mono tabular-nums">{row.student.adm}</strong>
        </div>
        <div>
          <span className="text-slate-500">Class / Stream:</span> <strong>{row.className}</strong>
        </div>
        <div>
          <span className="text-slate-500">Assessment No:</span>{' '}
          <strong className="font-mono">{row.student.assessmentNumber || '—'}</strong>
        </div>
        <div>
          <span className="text-slate-500">Pathway:</span>{' '}
          <strong>
            {row.system === 'CBC'
              ? row.student.pathway || school.classes[row.className]?.pathway || '—'
              : '8-4-4 Track'}
          </strong>
        </div>
        <div>
          <span className="text-slate-500">Attendance:</span>{' '}
          <strong className="tabular-nums">
            {attendance.length ? `${present}/${attendance.length} days` : 'Not logged'}
          </strong>
        </div>
      </div>

      {/* KPI Summary Strip */}
      <div className="mb-3 grid grid-cols-3 gap-2 text-center text-xs sm:grid-cols-6">
        <div className="rounded border border-slate-300 p-2">
          <p className="text-[10px] uppercase tracking-wide text-slate-500">Total Marks</p>
          <p className="font-mono text-sm font-bold tabular-nums">
            {row.total}/{row.possible}
          </p>
        </div>
        <div className="rounded border border-slate-300 p-2">
          <p className="text-[10px] uppercase tracking-wide text-slate-500">Mean Score</p>
          <p className="font-mono text-sm font-bold tabular-nums">
            {row.overall === null ? '—' : `${row.overall}%`}
          </p>
        </div>
        <div className="rounded border border-slate-300 bg-[#0F1F33]/5 p-2">
          <p className="text-[10px] uppercase tracking-wide text-slate-500">
            {row.system === 'CBC' ? 'Level' : 'Mean Grade'}
          </p>
          <p className="text-sm font-bold text-[#0F1F33]">{row.grade}</p>
        </div>
        <div className="rounded border border-slate-300 p-2">
          <p className="text-[10px] uppercase tracking-wide text-slate-500">Points / Dev</p>
          <p className="font-mono text-sm font-bold tabular-nums">
            {row.points}{' '}
            <span className={`text-[11px] ${devBadge.cls}`}>{devBadge.text}</span>
          </p>
        </div>
        <div className="rounded border border-slate-300 p-2">
          <p className="text-[10px] uppercase tracking-wide text-slate-500">Stream Pos</p>
          <p className="font-mono text-sm font-bold tabular-nums">
            {row.position}/{classTotal}
          </p>
        </div>
        <div className="rounded border border-slate-300 p-2">
          <p className="text-[10px] uppercase tracking-wide text-slate-500">Overall Pos</p>
          <p className="font-mono text-sm font-bold tabular-nums">
            {cohortPos !== undefined && cohortTotal ? `${cohortPos}/${cohortTotal}` : `${row.position}/${classTotal}`}
          </p>
        </div>
      </div>

      {/* Subject Performance Table with Class Mean, Rank, Deviation, and Visual Bar */}
      <table className="mb-3 w-full border-collapse text-[11px]">
        <thead>
          <tr className="bg-[#0F1F33] text-white">
            <th className="border border-slate-400 px-2 py-1.5 text-left">Learning Area / Subject</th>
            <th className="border border-slate-400 px-2 py-1.5 text-right">Mark</th>
            <th className="border border-slate-400 px-2 py-1.5 text-right">%</th>
            <th className="border border-slate-400 px-2 py-1.5 text-left w-24">Performance</th>
            <th className="border border-slate-400 px-2 py-1.5 text-center">
              {row.system === 'CBC' ? 'Level' : 'Grade'}
            </th>
            <th className="border border-slate-400 px-1.5 py-1.5 text-right">Avg</th>
            <th className="border border-slate-400 px-1.5 py-1.5 text-center">Rank</th>
            <th className="border border-slate-400 px-1.5 py-1.5 text-right">Dev</th>
            <th className="border border-slate-400 px-2 py-1.5 text-left">Subject Remark</th>
          </tr>
        </thead>
        <tbody>
          {row.subjectMarks.map((m) => {
            const bench = subjectBenchmarks?.[m.sub];
            const subRank = bench?.ranks?.[row.student.adm];
            const prevPct = prevSubjectMap?.[m.sub];
            const subDev =
              m.pct !== null && typeof prevPct === 'number' ? formatDev(m.pct - prevPct) : { text: '—', cls: 'text-slate-400' };
            const barWidth = m.pct === null ? 0 : Math.max(0, Math.min(100, m.pct));
            const barColor =
              m.pct === null
                ? 'bg-slate-200'
                : m.pct >= 73
                  ? 'bg-emerald-600'
                  : m.pct >= 48
                    ? 'bg-[#0F627A]'
                    : 'bg-amber-600';

            return (
              <tr key={m.sub} className="even:bg-slate-50/70">
                <td className="border border-slate-300 px-2 py-1.5 font-medium">{m.sub}</td>
                <td className="border border-slate-300 px-2 py-1.5 text-right font-mono tabular-nums">
                  {m.pct === null ? '—' : `${m.raw}/${m.out}`}
                </td>
                <td className="border border-slate-300 px-2 py-1.5 text-right font-mono font-semibold tabular-nums">
                  {m.pct === null ? '—' : `${m.pct}%`}
                </td>
                <td className="border border-slate-300 px-2 py-1.5">
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                    <div className={`h-full rounded-full ${barColor}`} style={{ width: `${barWidth}%` }} />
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

      {/* Analytics Row: Trend Chart + Comparison / Fee Summary */}
      <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="rounded border border-slate-200 bg-slate-50/60 p-2.5">
          <div className="mb-1.5 flex items-center justify-between text-[10px] font-bold uppercase tracking-wide text-slate-600">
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
                    <rect x={x} y={y} width={barW} height={h} rx="2" fill="#0F627A" />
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
            <p className="py-3 text-[11px] text-slate-500">
              Multi-exam trend graph appears automatically once 2+ assessments are recorded.
            </p>
          )}
        </div>

        <div className="space-y-2 rounded border border-slate-200 bg-slate-50/60 p-2.5 text-[11px]">
          {showFees && fee.scheduled > 0 && (
            <div>
              <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-slate-600">
                Fee Balance Summary
              </p>
              <div className="grid grid-cols-3 gap-2 font-mono tabular-nums">
                <div>
                  <span className="block font-sans text-[10px] text-slate-500">Billed</span>
                  <strong>KSh {fee.scheduled.toLocaleString('en-KE')}</strong>
                </div>
                <div>
                  <span className="block font-sans text-[10px] text-slate-500">Paid</span>
                  <strong className="text-emerald-700">KSh {fee.paid.toLocaleString('en-KE')}</strong>
                </div>
                <div>
                  <span className="block font-sans text-[10px] text-slate-500">Balance</span>
                  <strong className={fee.balance > 0 ? 'text-red-700' : 'text-emerald-700'}>
                    KSh {Math.max(0, fee.balance).toLocaleString('en-KE')}
                  </strong>
                </div>
              </div>
            </div>
          )}
          <div className={showFees && fee.scheduled > 0 ? 'border-t border-slate-200 pt-1.5' : ''}>
            <p className="text-[10px] font-bold uppercase tracking-wide text-slate-600">
              Conduct &amp; Term Dates
            </p>
            <p className="mt-0.5 text-slate-700">
              Discipline Notes: <strong>{disciplineCount}</strong>
              {closingDate ? ` · Closed: ${closingDate}` : ''}
              {openingDate ? ` · Opens: ${openingDate}` : ''}
            </p>
          </div>
          {competencies.length > 0 && (
            <div className="border-t border-slate-200 pt-1.5">
              <p className="text-[10px] font-bold uppercase tracking-wide text-slate-600">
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
        <p className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5">
          <strong>Class Teacher:</strong> {automaticRemark(row, 'class')}
        </p>
        <p className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5">
          <strong>HOD:</strong> {automaticRemark(row, 'hod')}
        </p>
        <p className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5">
          <strong>Principal:</strong> {automaticRemark(row, 'principal')}
        </p>
      </div>

      {/* Grading Legend */}
      <div className="mt-2.5 rounded border border-slate-200 px-2.5 py-1.5 text-[10px] text-slate-600">
        <strong>{row.system === 'CBC' ? 'CBC Key:' : '8-4-4 Key:'}</strong> {bandKey.join(' · ')}
      </div>

      <div className="mt-7 grid grid-cols-3 gap-6 text-center text-xs">
        <div className="border-t border-slate-500 pt-1.5">Class Teacher</div>
        <div className="border-t border-slate-500 pt-1.5">Head of Department</div>
        <div className="border-t border-slate-500 pt-1.5">Principal / Stamp</div>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400">
        <span>
          {examNames.length > 0 ? `Assessments: ${examNames.join(', ')}` : ''}
        </span>
        <span className="font-mono">Verification Ref: {refCode}</span>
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

function shortSubjectLabel(sub: string): string {
  const clean = sub.trim();
  if (clean.length <= 10) return clean;
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return words.map((w) => w.slice(0, 4)).join(' ').slice(0, 11);
  }
  return clean.slice(0, 9);
}

export function MeritBroadsheetTable({
  school,
  rows,
  subjects,
  system,
  prevRows,
  prevExamLabel,
  showClassCol = true,
  compact = false,
}: {
  school: SchoolData;
  rows: ComputedLearnerRow[];
  subjects: string[];
  system: CurriculumSystem;
  prevRows?: ComputedLearnerRow[];
  prevExamLabel?: string;
  showClassCol?: boolean;
  compact?: boolean;
}) {
  const prevByKey = new Map<string, ComputedLearnerRow>();
  (prevRows || []).forEach((pr) => {
    prevByKey.set(`${pr.className}|${pr.student.adm}`, pr);
    prevByKey.set(pr.student.adm, pr);
  });

  const scored = rows.filter((r) => r.overall !== null);
  const classMeanExact = scored.length
    ? scored.reduce((a, r) => a + (r.overall || 0), 0) / scored.length
    : null;
  const classTotalMean = scored.length
    ? Math.round(scored.reduce((a, r) => a + r.total, 0) / scored.length)
    : null;
  const possibleMax = rows[0]?.possible || subjects.length * 100;

  const devList: number[] = [];
  rows.forEach((r) => {
    const prev = prevByKey.get(`${r.className}|${r.student.adm}`) || prevByKey.get(r.student.adm);
    if (r.overall !== null && prev && prev.overall !== null) {
      devList.push(r.overall - prev.overall);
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
    const prevVals = (prevRows || [])
      .map((r) => r.subjectMarks.find((m) => m.sub === sub)?.pct)
      .filter((v): v is number => v !== null && v !== undefined);
    const prevMean = prevVals.length
      ? prevVals.reduce((a, b) => a + b, 0) / prevVals.length
      : null;
    const dev = mean !== null && prevMean !== null ? mean - prevMean : null;
    return { sub, count: vals.length, mean, dev };
  });

  const hasPrev = Boolean(prevRows && prevRows.length > 0);
  const cellPad = compact ? 'px-1.5 py-1' : 'px-2 py-1.5';

  return (
    <div className="w-full overflow-x-auto">
      <table className={`w-full border-collapse ${compact ? 'text-[10px]' : 'text-[11px]'}`}>
        <thead>
          <tr className="bg-[#0F1F33] text-white">
            <th className={`border border-slate-500 ${cellPad} text-center whitespace-nowrap`}>Pos</th>
            <th className={`border border-slate-500 ${cellPad} text-left whitespace-nowrap`}>ADM</th>
            <th className={`border border-slate-500 ${cellPad} text-left whitespace-nowrap min-w-[130px]`}>
              Learner Name
            </th>
            {showClassCol && (
              <th className={`border border-slate-500 ${cellPad} text-left whitespace-nowrap`}>Class</th>
            )}
            {subjects.map((sub) => (
              <th
                key={sub}
                title={sub}
                className={`border border-slate-500 ${cellPad} text-center whitespace-nowrap`}
              >
                {shortSubjectLabel(sub)}
              </th>
            ))}
            <th className={`border border-slate-500 bg-[#0B4D61] ${cellPad} text-right whitespace-nowrap`}>
              Total
            </th>
            <th className={`border border-slate-500 bg-[#0B4D61] ${cellPad} text-right whitespace-nowrap`}>
              Mean
            </th>
            <th className={`border border-slate-500 bg-[#0B4D61] ${cellPad} text-center whitespace-nowrap`}>
              {system === 'CBC' ? 'Level' : 'Grade'}
            </th>
            <th className={`border border-slate-500 bg-[#0B4D61] ${cellPad} text-center whitespace-nowrap`}>
              Ov. Pos
            </th>
            <th
              title={hasPrev && prevExamLabel ? `Deviation vs ${prevExamLabel}` : 'Mean deviation vs previous exam'}
              className={`border border-slate-500 bg-[#0B4D61] ${cellPad} text-right whitespace-nowrap`}
            >
              Dev
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td
                colSpan={subjects.length + (showClassCol ? 9 : 8)}
                className="border border-slate-300 px-3 py-6 text-center text-xs text-slate-500"
              >
                No learners found for this selection.
              </td>
            </tr>
          ) : (
            rows.map((r) => {
              const prev =
                prevByKey.get(`${r.className}|${r.student.adm}`) || prevByKey.get(r.student.adm);
              const devVal =
                r.overall !== null && prev && prev.overall !== null ? r.overall - prev.overall : null;
              const devFmt = formatSignedNum(devVal, '');

              return (
                <tr key={`${r.className}-${r.student.adm}`} className="even:bg-slate-50/80 hover:bg-sky-50/40">
                  <td className={`border border-slate-300 ${cellPad} text-center font-mono font-bold tabular-nums`}>
                    {r.position}
                  </td>
                  <td className={`border border-slate-300 ${cellPad} font-mono tabular-nums whitespace-nowrap`}>
                    {r.student.adm}
                  </td>
                  <td className={`border border-slate-300 ${cellPad} font-medium whitespace-nowrap`}>
                    {r.student.name}
                  </td>
                  {showClassCol && (
                    <td className={`border border-slate-300 ${cellPad} whitespace-nowrap text-slate-700`}>
                      {r.className}
                    </td>
                  )}
                  {r.subjectMarks.map((m) => (
                    <td
                      key={m.sub}
                      className={`border border-slate-300 ${cellPad} text-center font-mono tabular-nums whitespace-nowrap`}
                    >
                      {m.pct === null ? (
                        <span className="text-slate-400">—</span>
                      ) : (
                        <span className="inline-flex flex-col leading-tight">
                          <span className="font-semibold text-[#0F1F33]">{m.pct}</span>
                          <span className="text-[9px] text-slate-500">
                            {computeGrade(m.pct, r.system, school.gradingScale)}
                          </span>
                        </span>
                      )}
                    </td>
                  ))}
                  <td className={`border border-slate-300 bg-slate-50/90 ${cellPad} text-right font-mono font-semibold tabular-nums whitespace-nowrap`}>
                    {r.recorded === 0 ? '—' : `${r.total}/${r.possible}`}
                  </td>
                  <td className={`border border-slate-300 bg-slate-50/90 ${cellPad} text-right font-mono font-bold tabular-nums whitespace-nowrap`}>
                    {r.overall === null ? '—' : `${r.overall}%`}
                  </td>
                  <td className={`border border-slate-300 bg-slate-50/90 ${cellPad} text-center font-bold whitespace-nowrap`}>
                    {r.grade}
                  </td>
                  <td className={`border border-slate-300 bg-slate-50/90 ${cellPad} text-center font-mono font-bold tabular-nums whitespace-nowrap`}>
                    {r.position === '—' ? '—' : `${r.position}/${scored.length}`}
                  </td>
                  <td
                    className={`border border-slate-300 bg-slate-50/90 ${cellPad} text-right font-mono tabular-nums whitespace-nowrap ${devFmt.cls}`}
                  >
                    {devFmt.text}
                  </td>
                </tr>
              );
            })
          )}
        </tbody>
        {rows.length > 0 && (
          <tfoot>
            <tr className="bg-slate-100 font-bold text-[#0F1F33]">
              <td
                colSpan={showClassCol ? 4 : 3}
                className={`border border-slate-400 ${cellPad} text-left uppercase tracking-wide`}
              >
                Mean Score
              </td>
              {subjectSummary.map((st) => (
                <td
                  key={st.sub}
                  className={`border border-slate-400 ${cellPad} text-center font-mono tabular-nums whitespace-nowrap`}
                >
                  {st.mean === null ? (
                    '—'
                  ) : (
                    <span className="inline-flex flex-col leading-tight">
                      <span>{st.mean.toFixed(1)}</span>
                      <span className="text-[9px] font-semibold text-[#0F627A]">
                        {computeGrade(Math.round(st.mean), system, school.gradingScale)}
                      </span>
                    </span>
                  )}
                </td>
              ))}
              <td className={`border border-slate-400 ${cellPad} text-right font-mono tabular-nums whitespace-nowrap`}>
                {classTotalMean === null ? '—' : `${classTotalMean}/${possibleMax}`}
              </td>
              <td className={`border border-slate-400 ${cellPad} text-right font-mono tabular-nums whitespace-nowrap`}>
                {classMeanExact === null ? '—' : `${classMeanExact.toFixed(1)}%`}
              </td>
              <td className={`border border-slate-400 ${cellPad} text-center whitespace-nowrap`}>
                {classMeanExact === null
                  ? '—'
                  : computeGrade(Math.round(classMeanExact), system, school.gradingScale)}
              </td>
              <td className={`border border-slate-400 ${cellPad} text-center font-mono tabular-nums`}>
                —
              </td>
              <td
                className={`border border-slate-400 ${cellPad} text-right font-mono tabular-nums whitespace-nowrap ${formatSignedNum(classMeanDev, '').cls}`}
              >
                {formatSignedNum(classMeanDev, '').text}
              </td>
            </tr>
            <tr className="bg-slate-50 text-slate-600">
              <td
                colSpan={showClassCol ? 4 : 3}
                className={`border border-slate-300 ${cellPad} text-left text-[10px] font-semibold`}
              >
                Entries Sat
              </td>
              {subjectSummary.map((st) => (
                <td
                  key={st.sub}
                  className={`border border-slate-300 ${cellPad} text-center font-mono text-[10px] tabular-nums`}
                >
                  {st.count}
                </td>
              ))}
              <td
                colSpan={5}
                className={`border border-slate-300 ${cellPad} text-right text-[10px] text-slate-600`}
              >
                {scored.length} scored / {rows.length} learners
                {hasPrev && prevExamLabel ? ` · Dev vs ${prevExamLabel}` : ' · Add 2+ exams for Dev'}
              </td>
            </tr>
            {hasPrev && (
              <tr className="bg-slate-50 text-slate-700">
                <td
                  colSpan={showClassCol ? 4 : 3}
                  className={`border border-slate-300 ${cellPad} text-left text-[10px] font-semibold`}
                >
                  Mean Dev vs Prev
                </td>
                {subjectSummary.map((st) => {
                  const fmt = formatSignedNum(st.dev, '');
                  return (
                    <td
                      key={st.sub}
                      className={`border border-slate-300 ${cellPad} text-center font-mono text-[10px] tabular-nums ${fmt.cls}`}
                    >
                      {fmt.text}
                    </td>
                  );
                })}
                <td
                  colSpan={5}
                  className={`border border-slate-300 ${cellPad} text-right font-mono text-[10px] tabular-nums ${formatSignedNum(classMeanDev, '').cls}`}
                >
                  Class Mean Dev: {formatSignedNum(classMeanDev, '%').text}
                </td>
              </tr>
            )}
          </tfoot>
        )}
      </table>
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
  showClassCol?: boolean;
}) {
  const scored = rows.filter((r) => r.overall !== null);
  const meanScoreExact =
    scored.length > 0 ? scored.reduce((a, r) => a + (r.overall || 0), 0) / scored.length : 0;
  const meanScore = Math.round(meanScoreExact);

  const prevByKey = new Map<string, ComputedLearnerRow>();
  (prevRows || []).forEach((pr) => {
    prevByKey.set(`${pr.className}|${pr.student.adm}`, pr);
    prevByKey.set(pr.student.adm, pr);
  });

  const devList: number[] = [];
  rows.forEach((r) => {
    const prev = prevByKey.get(`${r.className}|${r.student.adm}`) || prevByKey.get(r.student.adm);
    if (r.overall !== null && prev && prev.overall !== null) {
      devList.push(r.overall - prev.overall);
    }
  });
  const classMeanDev = devList.length
    ? devList.reduce((a, b) => a + b, 0) / devList.length
    : null;

  const subjectStats = subjects
    .map((sub) => {
      const vals = rows
        .map((r) => r.subjectMarks.find((m) => m.sub === sub)?.pct)
        .filter((v): v is number => v !== null && v !== undefined);
      const mean = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
      const prevVals = (prevRows || [])
        .map((r) => r.subjectMarks.find((m) => m.sub === sub)?.pct)
        .filter((v): v is number => v !== null && v !== undefined);
      const prevMean = prevVals.length
        ? prevVals.reduce((a, b) => a + b, 0) / prevVals.length
        : null;
      const dev = mean !== null && prevMean !== null ? mean - prevMean : null;
      return { sub, count: vals.length, mean, dev };
    })
    .sort((a, b) => (b.mean ?? -1) - (a.mean ?? -1));

  const gradeCounts: Record<string, number> = {};
  scored.forEach((r) => {
    gradeCounts[r.grade] = (gradeCounts[r.grade] || 0) + 1;
  });

  const devBadge = formatSignedNum(classMeanDev, '%');

  return (
    <div className="space-y-6">
      <section className="print-sheet rounded-lg border border-slate-300 bg-white p-5 text-slate-900">
        <DocHeader school={school} title={title} subtitle={subtitle} />

        <div className="mb-4 grid grid-cols-2 gap-2 text-center text-xs sm:grid-cols-5">
          <div className="rounded border border-slate-300 p-2">
            <p className="text-[10px] uppercase tracking-wide text-slate-500">Total Learners</p>
            <p className="font-mono text-base font-bold tabular-nums">{rows.length}</p>
          </div>
          <div className="rounded border border-slate-300 p-2">
            <p className="text-[10px] uppercase tracking-wide text-slate-500">Mean Score</p>
            <p className="font-mono text-base font-bold tabular-nums">
              {scored.length ? `${meanScoreExact.toFixed(1)}%` : '—'}
            </p>
          </div>
          <div className="rounded border border-slate-300 p-2">
            <p className="text-[10px] uppercase tracking-wide text-slate-500">
              {system === 'CBC' ? 'Mean Level' : 'Mean Grade'}
            </p>
            <p className="text-base font-bold">
              {scored.length ? computeGrade(meanScore, system, school.gradingScale) : '—'}
            </p>
          </div>
          <div className="rounded border border-slate-300 p-2">
            <p className="text-[10px] uppercase tracking-wide text-slate-500">Mean Deviation</p>
            <p className={`font-mono text-base font-bold tabular-nums ${devBadge.cls}`}>
              {devBadge.text}
            </p>
          </div>
          <div className="rounded border border-slate-300 p-2">
            <p className="text-[10px] uppercase tracking-wide text-slate-500">Top Subject</p>
            <p className="truncate text-sm font-bold">{subjectStats[0]?.sub || '—'}</p>
          </div>
        </div>

        <MeritBroadsheetTable
          school={school}
          rows={rows}
          subjects={subjects}
          system={system}
          prevRows={prevRows}
          prevExamLabel={prevExamLabel}
          showClassCol={showClassCol}
          compact
        />

        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <h3 className="mb-2 text-xs font-bold uppercase text-slate-700">Subject Ranking</h3>
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="bg-slate-100">
                  <th className="border border-slate-300 px-2 py-1 text-left">Subject</th>
                  <th className="border border-slate-300 px-2 py-1 text-right">Sat</th>
                  <th className="border border-slate-300 px-2 py-1 text-right">Mean</th>
                  <th className="border border-slate-300 px-2 py-1 text-center">Level</th>
                  <th className="border border-slate-300 px-2 py-1 text-right">Dev</th>
                </tr>
              </thead>
              <tbody>
                {subjectStats.map((st) => {
                  const fmt = formatSignedNum(st.dev, '');
                  return (
                    <tr key={st.sub}>
                      <td className="border border-slate-300 px-2 py-1">{st.sub}</td>
                      <td className="border border-slate-300 px-2 py-1 text-right font-mono tabular-nums">
                        {st.count}
                      </td>
                      <td className="border border-slate-300 px-2 py-1 text-right font-mono tabular-nums">
                        {st.mean === null ? '—' : `${st.mean.toFixed(1)}%`}
                      </td>
                      <td className="border border-slate-300 px-2 py-1 text-center font-semibold">
                        {st.mean === null
                          ? '—'
                          : computeGrade(Math.round(st.mean), system, school.gradingScale)}
                      </td>
                      <td
                        className={`border border-slate-300 px-2 py-1 text-right font-mono tabular-nums ${fmt.cls}`}
                      >
                        {fmt.text}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div>
            <h3 className="mb-2 text-xs font-bold uppercase text-slate-700">
              {system === 'CBC' ? 'Achievement Distribution' : 'Grade Distribution'}
            </h3>
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="bg-slate-100">
                  <th className="border border-slate-300 px-2 py-1 text-left">Level / Grade</th>
                  <th className="border border-slate-300 px-2 py-1 text-right">Learners</th>
                  <th className="border border-slate-300 px-2 py-1 text-right">Share</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(gradeCounts).map(([g, count]) => (
                  <tr key={g}>
                    <td className="border border-slate-300 px-2 py-1 font-semibold">{g}</td>
                    <td className="border border-slate-300 px-2 py-1 text-right font-mono tabular-nums">
                      {count}
                    </td>
                    <td className="border border-slate-300 px-2 py-1 text-right font-mono tabular-nums">
                      {scored.length ? Math.round((count / scored.length) * 100) : 0}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="mt-8 grid grid-cols-3 gap-6 text-center text-xs">
          <div className="border-t border-slate-500 pt-1.5">Class Teacher / HOD</div>
          <div className="border-t border-slate-500 pt-1.5">Head of Examination</div>
          <div className="border-t border-slate-500 pt-1.5">Principal &amp; School Stamp</div>
        </div>
      </section>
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

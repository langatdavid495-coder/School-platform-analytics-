import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { AlertTriangle, TrendingUp, TrendingDown, Users } from 'lucide-react';
import { CurriculumSystem, SchoolData, SessionIdentity } from '../../types/kirwa';
import { getAccessibleClasses } from '../../lib/storage';
import {
  computeGrade,
  computeLearnerExamAverage,
  systemLabel,
} from '../../lib/grading';
import {
  DataTable,
  EmptyState,
  Field,
  PageHeader,
  Panel,
  StatCard,
  selectCls,
} from '../UI';

function bandBadgeClass(pct: number): string {
  if (pct >= 75) return 'bg-emerald-100 text-emerald-800 border-emerald-200';
  if (pct >= 50) return 'bg-amber-100 text-amber-800 border-amber-200';
  return 'bg-slate-200 text-slate-700 border-slate-300';
}

export function ProgressTrendsModule({
  school,
  session,
}: {
  school: SchoolData;
  session: SessionIdentity;
}) {
  const accessibleClasses = useMemo(() => getAccessibleClasses(school, session), [school, session]);
  const availableSystems = useMemo(() => {
    const s = new Set<CurriculumSystem>();
    accessibleClasses.forEach((cn) => {
      const sys = school.classes[cn]?.system;
      if (sys) s.add(sys);
    });
    return Array.from(s);
  }, [accessibleClasses, school]);

  const [system, setSystem] = useState<CurriculumSystem>(availableSystems[0] || 'CBC');
  const activeSystem: CurriculumSystem = availableSystems.includes(system)
    ? system
    : availableSystems[0] || 'CBC';

  const systemClasses = useMemo(
    () => accessibleClasses.filter((cn) => school.classes[cn]?.system === activeSystem),
    [accessibleClasses, school, activeSystem],
  );

  const [selectedClass, setSelectedClass] = useState<string>('ALL');
  const scopedClasses =
    selectedClass !== 'ALL' && systemClasses.includes(selectedClass)
      ? [selectedClass]
      : systemClasses;

  const examNames = useMemo(() => school.exams.map((e) => e.name), [school.exams]);

  const learners = useMemo(() => {
    const out: Array<{
      adm: string;
      name: string;
      className: string;
      subjects: string[];
      series: Array<{ exam: string; avg: number }>;
      latest: number | null;
      prev: number | null;
      delta: number | null;
    }> = [];

    scopedClasses.forEach((cn) => {
      const cls = school.classes[cn];
      if (!cls) return;
      Object.values(cls.students || {}).forEach((st) => {
        if (session.role === 'LEARNER' && st.adm !== session.learnerAdm) return;
        if (session.role === 'PARENT' && st.adm !== session.childAdm) return;
        const series: Array<{ exam: string; avg: number }> = [];
        examNames.forEach((ex) => {
          const avg = computeLearnerExamAverage(st, ex, cls.subjects || []);
          if (avg !== null) series.push({ exam: ex, avg });
        });
        const latest = series.length > 0 ? series[series.length - 1].avg : null;
        const prev = series.length > 1 ? series[series.length - 2].avg : null;
        const delta = latest !== null && prev !== null ? latest - prev : null;
        out.push({
          adm: st.adm,
          name: st.name,
          className: cn,
          subjects: cls.subjects || [],
          series,
          latest,
          prev,
          delta,
        });
      });
    });

    return out.sort((a, b) => a.name.localeCompare(b.name));
  }, [scopedClasses, school, examNames, session]);

  const [selectedAdm, setSelectedAdm] = useState<string>('');
  const activeLearner =
    learners.find((l) => l.adm === selectedAdm) || learners[0] || null;

  // Cohort trajectory strictly within the selected curriculum system
  const cohortTrendData = useMemo(() => {
    return examNames.map((ex) => {
      const vals = learners
        .map((l) => l.series.find((s) => s.exam === ex)?.avg)
        .filter((v): v is number => typeof v === 'number');
      const mean = vals.length > 0 ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10 : null;
      const top = vals.length > 0 ? Math.max(...vals) : null;
      const low = vals.length > 0 ? Math.min(...vals) : null;
      return {
        exam: ex.length > 20 ? ex.slice(0, 18) + '…' : ex,
        fullExam: ex,
        mean,
        top,
        low,
        entries: vals.length,
      };
    });
  }, [examNames, learners]);

  // Individual learner chart data vs cohort mean
  const learnerTrendData = useMemo(() => {
    if (!activeLearner) return [];
    return examNames.map((ex) => {
      const learnerVal = activeLearner.series.find((s) => s.exam === ex)?.avg ?? null;
      const cohortMean = cohortTrendData.find((c) => c.fullExam === ex)?.mean ?? null;
      return {
        exam: ex.length > 18 ? ex.slice(0, 16) + '…' : ex,
        learner: learnerVal,
        cohortMean,
      };
    });
  }, [activeLearner, examNames, cohortTrendData]);

  // Subject comparison for the active learner (latest vs previous exam)
  const subjectCompareData = useMemo(() => {
    if (!activeLearner) return [];
    const st = school.classes[activeLearner.className]?.students[activeLearner.adm];
    if (!st) return [];
    const latestExam = activeLearner.series[activeLearner.series.length - 1]?.exam;
    const prevExam = activeLearner.series.length > 1 ? activeLearner.series[activeLearner.series.length - 2]?.exam : null;
    if (!latestExam) return [];
    return activeLearner.subjects
      .map((sub) => {
        const curr = st.marks?.[latestExam]?.[sub]?.pct ?? null;
        const prev = prevExam ? st.marks?.[prevExam]?.[sub]?.pct ?? null : null;
        return {
          subject: sub.length > 14 ? sub.slice(0, 12) + '…' : sub,
          fullSubject: sub,
          current: curr,
          previous: prev,
          delta: curr !== null && prev !== null ? curr - prev : null,
        };
      })
      .filter((x) => x.current !== null || x.previous !== null);
  }, [activeLearner, school]);

  // Early-warning watchlist: drop >= 5% OR latest average < 50%
  const watchlist = useMemo(() => {
    return learners
      .filter((l) => l.latest !== null && (l.latest < 50 || (l.delta !== null && l.delta <= -5)))
      .sort((a, b) => (a.delta ?? 0) - (b.delta ?? 0));
  }, [learners]);

  const improvingCount = learners.filter((l) => l.delta !== null && l.delta > 0).length;
  const cohortLatestMean = (() => {
    const vals = learners.map((l) => l.latest).filter((v): v is number => v !== null);
    return vals.length > 0 ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10 : null;
  })();

  if (availableSystems.length === 0 || examNames.length === 0) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Progress Trends & Early Warning"
          description="Track cross-term learner growth and catch slipping performance early."
        />
        <EmptyState
          title="Not enough assessment data yet"
          description="Create assessment cycles and record marks to unlock cross-term progress curves and the early-warning watchlist."
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Progress Trends & Early Warning"
        description="Cross-term performance curves separated strictly by curriculum (CBC / CBE vs 8-4-4), with automatic intervention alerts."
      />

      {/* Strict Curriculum & Class Filter */}
      <Panel>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label="Curriculum System (Never Combined)">
            <select
              className={selectCls}
              value={activeSystem}
              onChange={(e) => {
                setSystem(e.target.value as CurriculumSystem);
                setSelectedClass('ALL');
                setSelectedAdm('');
              }}
            >
              {availableSystems.map((sys) => (
                <option key={sys} value={sys}>
                  {systemLabel(sys)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Class / Stream">
            <select
              className={selectCls}
              value={selectedClass}
              onChange={(e) => {
                setSelectedClass(e.target.value);
                setSelectedAdm('');
              }}
            >
              <option value="ALL">All {systemLabel(activeSystem)} Classes</option>
              {systemClasses.map((cn) => (
                <option key={cn} value={cn}>
                  {cn}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Focus Learner">
            <select
              className={selectCls}
              value={activeLearner?.adm || ''}
              onChange={(e) => setSelectedAdm(e.target.value)}
            >
              {learners.map((l) => (
                <option key={l.adm} value={l.adm}>
                  {l.name} ({l.adm})
                </option>
              ))}
            </select>
          </Field>
        </div>
      </Panel>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          label={`${systemLabel(activeSystem)} Learners`}
          value={learners.length}
          meta={`${scopedClasses.length} class stream(s)`}
          icon={Users}
        />
        <StatCard
          label="Latest Mean (%)"
          value={cohortLatestMean !== null ? `${cohortLatestMean}%` : '—'}
          meta={
            cohortLatestMean !== null
              ? computeGrade(Math.round(cohortLatestMean), activeSystem, school.gradingScale)
              : 'No scores yet'
          }
          icon={TrendingUp}
        />
        <StatCard
          label="Improving Learners"
          value={improvingCount}
          meta="Gained marks vs previous exam"
          icon={TrendingUp}
        />
        <StatCard
          label="Early-Warning Flags"
          value={watchlist.length}
          meta="Drop ≥ 5% or mean < 50%"
          icon={AlertTriangle}
        />
      </div>

      {/* Cohort Trajectory Chart */}
      <Panel
        title={`${systemLabel(activeSystem)} Cohort Trajectory`}
        subtitle="Assessment-by-assessment mean, top learner, and lowest score (Green ≥75%, Yellow 50–74%, Gray <50%)."
      >
        <div className="h-[290px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={cohortTrendData} margin={{ top: 10, right: 20, left: 0, bottom: 10 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
              <XAxis dataKey="exam" tick={{ fontSize: 11, fill: '#475569' }} />
              <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#475569' }} unit="%" />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Line
                type="monotone"
                dataKey="top"
                name="Highest (%)"
                stroke="#059669"
                strokeWidth={2}
                dot={{ r: 4 }}
                connectNulls
              />
              <Line
                type="monotone"
                dataKey="mean"
                name="Cohort Mean (%)"
                stroke="#D97706"
                strokeWidth={3}
                dot={{ r: 5 }}
                connectNulls
              />
              <Line
                type="monotone"
                dataKey="low"
                name="Lowest (%)"
                stroke="#64748B"
                strokeWidth={2}
                strokeDasharray="4 4"
                dot={{ r: 4 }}
                connectNulls
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </Panel>

      {/* Individual Learner Progress & Subject Comparison */}
      {activeLearner && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Panel
            title={`Individual Curve · ${activeLearner.name}`}
            subtitle={`${activeLearner.className} · ADM ${activeLearner.adm}`}
          >
            <div className="h-[260px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={learnerTrendData} margin={{ top: 10, right: 16, left: 0, bottom: 10 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="exam" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#475569' }} unit="%" />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Line
                    type="monotone"
                    dataKey="learner"
                    name={activeLearner.name}
                    stroke="#1E3A8A"
                    strokeWidth={3}
                    dot={{ r: 5 }}
                    connectNulls
                  />
                  <Line
                    type="monotone"
                    dataKey="cohortMean"
                    name="Cohort Mean"
                    stroke="#94A3B8"
                    strokeWidth={2}
                    strokeDasharray="4 4"
                    dot={{ r: 3 }}
                    connectNulls
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </Panel>

          <Panel
            title="Subject Comparison"
            subtitle="Latest assessment vs previous assessment scores"
          >
            <div className="h-[260px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={subjectCompareData} margin={{ top: 10, right: 16, left: 0, bottom: 10 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="subject" tick={{ fontSize: 10, fill: '#475569' }} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#475569' }} unit="%" />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="previous" name="Previous (%)" fill="#94A3B8" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="current" name="Latest (%)" fill="#1E3A8A" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Panel>
        </div>
      )}

      {/* Early-Warning Watchlist */}
      <Panel
        title="Early-Warning Watchlist"
        subtitle="Learners whose mean dropped by 5% or more compared to the previous exam, or currently sit below 50%."
      >
        <DataTable
          headers={['Learner', 'ADM', 'Class', 'Prev %', 'Latest %', 'Change', 'Band / Action']}
          numericCols={[3, 4, 5]}
          rows={watchlist.map((w) => {
            const latestVal = w.latest ?? 0;
            const note =
              w.delta !== null && w.delta <= -5
                ? 'Sharp drop — schedule review'
                : latestVal < 50
                  ? 'Below 50% — guided revision'
                  : 'Monitor closely';
            return [
              <button
                key={`n-${w.adm}`}
                type="button"
                onClick={() => setSelectedAdm(w.adm)}
                className="font-semibold text-[#1E3A8A] hover:underline cursor-pointer text-left"
              >
                {w.name}
              </button>,
              <span key={`a-${w.adm}`} className="font-mono text-xs">
                {w.adm}
              </span>,
              w.className,
              w.prev !== null ? `${w.prev}%` : '—',
              <span
                key={`l-${w.adm}`}
                className={`inline-block rounded border px-2 py-0.5 text-xs font-semibold ${bandBadgeClass(
                  latestVal,
                )}`}
              >
                {latestVal}%
              </span>,
              w.delta !== null ? (
                <span
                  key={`d-${w.adm}`}
                  className={`inline-flex items-center gap-1 font-semibold ${
                    w.delta < 0 ? 'text-red-700' : 'text-emerald-700'
                  }`}
                >
                  {w.delta < 0 ? (
                    <TrendingDown className="h-3.5 w-3.5" />
                  ) : (
                    <TrendingUp className="h-3.5 w-3.5" />
                  )}
                  {w.delta > 0 ? `+${w.delta}%` : `${w.delta}%`}
                </span>
              ) : (
                '—'
              ),
              <span key={`ac-${w.adm}`} className="text-xs text-slate-600">
                {note}
              </span>,
            ];
          })}
          emptyText="No learners currently flagged for early-warning intervention in this curriculum group."
        />
      </Panel>
    </div>
  );
}

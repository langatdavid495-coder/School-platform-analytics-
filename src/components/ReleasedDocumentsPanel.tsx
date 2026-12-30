import { useMemo } from 'react';
import { Download, FileCheck2, FileSpreadsheet, FileText } from 'lucide-react';
import {
  computeCohortRows,
  computeGrade,
  computeSubjectBenchmarks,
  downloadCsv,
  downloadReleaseMeritCsv,
  getPreviousExamNames,
  systemLabel,
} from '../lib/grading';
import { getAccessibleClasses } from '../lib/storage';
import { GradeRelease, SchoolData, SessionIdentity } from '../types/kirwa';
import {
  LearnerReportDocument,
  MeritListDocument,
  ReleaseFormDocument,
  ReleaseMeritReportDocument,
} from './PrintDocuments';
import { Button, DataTable, Panel, useUI } from './UI';

export function ReleasedDocumentsPanel({
  school,
  session,
  mode = 'auto',
}: {
  school: SchoolData;
  session: SessionIdentity;
  mode?: 'auto' | 'reports-table';
}) {
  const { openPrint, toast } = useUI();

  const isExecutiveReleasePanel = ['HOE', 'HOS', 'PRINCIPAL'].includes(session.role);
  const isStaffReleaseViewer = ['HOE', 'HOS', 'PRINCIPAL', 'DEPUTY', 'HOD'].includes(session.role);
  const isClassTeacher = session.role === 'CT';

  const allowedClasses = useMemo(
    () => getAccessibleClasses(school, session),
    [school, session],
  );

  // Filter releases appropriately by role and sort newest first
  const visibleReleases = useMemo(() => {
    const sorted = [...school.gradeReleases].sort((a, b) =>
      String(b.createdAt || '').localeCompare(String(a.createdAt || '')),
    );
    if (isExecutiveReleasePanel || (mode === 'reports-table' && isStaffReleaseViewer)) {
      return sorted;
    }
    if (isClassTeacher) {
      return sorted.filter((rel) =>
        rel.classNames.some((cn) => allowedClasses.includes(cn)),
      );
    }
    return [];
  }, [allowedClasses, isClassTeacher, isExecutiveReleasePanel, isStaffReleaseViewer, mode, school.gradeReleases]);

  if (visibleReleases.length === 0) {
    return null;
  }

  const targetClassesForTeacher = (rel: GradeRelease) => {
    const matching = rel.classNames.filter((cn) => allowedClasses.includes(cn));
    return matching.length > 0 ? matching : allowedClasses;
  };

  const safeClassesForRelease = (rel: GradeRelease): string[] => {
    const matchingSys = rel.classNames.filter(
      (cn) => school.classes[cn] && school.classes[cn].system === rel.system,
    );
    return matchingSys.length > 0 ? matchingSys : rel.classNames;
  };

  const handleOpenReleaseForm = (rel: GradeRelease) => {
    const scopedClasses = safeClassesForRelease(rel);
    const comp = computeCohortRows(school, scopedClasses, rel.exams);
    const prevNames = getPreviousExamNames(school, rel.exams);
    const prevComp = prevNames.length
      ? computeCohortRows(school, scopedClasses, prevNames)
      : null;
    const modeLabel = rel.mode === 'combined' ? `${rel.term} Combined Assessments` : rel.exam;
    openPrint(
      `Official Releasing Form — ${rel.grade} (${systemLabel(rel.system)})`,
      <ReleaseFormDocument
        school={school}
        gradeLabel={rel.grade}
        classNames={scopedClasses}
        system={rel.system}
        modeLabel={modeLabel}
        examNames={rel.exams}
        rows={comp.rows}
        subjects={comp.subjects}
        prevRows={prevComp?.rows}
        prevExamLabel={prevNames[0] || ''}
        missingCount={0}
        released
        releasedAt={rel.createdAt}
        releasedByName={rel.releasedByName || school.hoe.name}
        releasedByRole={rel.releasedByRole || 'HOE'}
        compactBreakAfter={false}
      />,
      true,
    );
  };

  const handleOpenMeritList = (rel: GradeRelease, targetClasses: string[], label: string) => {
    const comp = computeCohortRows(school, targetClasses, rel.exams);
    if (comp.rows.length === 0) {
      toast('No learners found for this release.', 'info');
      return;
    }
    const scopedCohort = safeClassesForRelease(rel);
    const cohortComp =
      scopedCohort.length > targetClasses.length
        ? computeCohortRows(school, scopedCohort, rel.exams)
        : comp;
    const prevNames = getPreviousExamNames(school, rel.exams);
    const prevComp = prevNames.length
      ? computeCohortRows(school, targetClasses, prevNames)
      : null;
    const modeLabel = rel.mode === 'combined' ? `${rel.term} Combined Assessments` : rel.exam;
    openPrint(
      `Official Merit List — ${label}`,
      <MeritListDocument
        school={school}
        title={
          targetClasses.length === 1
            ? `${rel.grade} - ${targetClasses[0]} - ${modeLabel}`
            : `${rel.grade} - ${systemLabel(rel.system)} Merit List - ${modeLabel}`
        }
        subtitle={`${rel.term || ''} · Released ${new Date(rel.createdAt).toLocaleDateString()}`}
        rows={comp.rows}
        subjects={comp.subjects}
        system={rel.system}
        prevRows={prevComp?.rows}
        prevExamLabel={prevNames[0] || ''}
        cohortRows={cohortComp.rows}
        gradeLabel={rel.grade}
        showClassCol={targetClasses.length > 1}
      />,
      true,
    );
  };

  const handleOpenReleaseMeritReport = (rel: GradeRelease, scope: 'school' | 'release') => {
    const targetClasses =
      scope === 'school'
        ? Object.keys(school.classes).filter((cn) => school.classes[cn]?.system === rel.system)
        : safeClassesForRelease(rel);
    const modeLabel = rel.mode === 'combined' ? `${rel.term} Combined Assessments` : rel.exam;
    openPrint(
      `Release Merit Report — ${scope === 'school' ? `All ${systemLabel(rel.system)} Forms` : rel.grade}`,
      <ReleaseMeritReportDocument
        school={school}
        classNames={targetClasses}
        examNames={rel.exams}
        modeLabel={modeLabel}
        termLabel={rel.term}
        preparedByName={rel.releasedByName || school.hoe.name}
        preparedByRole={rel.releasedByRole || 'HOE'}
        released
        releasedAt={rel.createdAt}
      />,
      true,
    );
  };

  const handleOpenReportForms = (rel: GradeRelease, targetClasses: string[], label: string) => {
    const classComp = computeCohortRows(school, targetClasses, rel.exams);
    if (classComp.rows.length === 0) {
      toast('No learners found for this class.', 'info');
      return;
    }
    const cohortComp = computeCohortRows(school, rel.classNames, rel.exams);
    const prevNames = getPreviousExamNames(school, rel.exams);
    const prevComp = prevNames.length
      ? computeCohortRows(school, targetClasses, prevNames)
      : null;
    const benchmarks = computeSubjectBenchmarks(classComp.rows, classComp.subjects);
    const validClass = classComp.rows.filter((r) => r.overall !== null);
    const classMean = validClass.length
      ? validClass.reduce((a, r) => a + (r.overall || 0), 0) / validClass.length
      : 0;
    const cohortTotal =
      cohortComp.rows.filter((r) => r.overall !== null).length || cohortComp.rows.length;
    const modeLabel = rel.mode === 'combined' ? `${rel.term} Combined Assessments` : rel.exam;

    openPrint(
      `Learner Report Forms — ${label}`,
      <div>
        {classComp.rows.map((row) => {
          const cohortRow = cohortComp.rows.find(
            (cr) => cr.student.adm === row.student.adm && cr.className === row.className,
          );
          const prevRow = prevComp?.rows.find((pr) => pr.student.adm === row.student.adm);
          const prevSubjectMap: Record<string, number | null> = {};
          prevRow?.subjectMarks.forEach((m) => {
            prevSubjectMap[m.sub] = m.pct;
          });
          return (
            <LearnerReportDocument
              key={`${row.className}-${row.student.adm}`}
              school={school}
              row={row}
              classTotal={validClass.length || classComp.rows.length}
              cohortPos={cohortRow?.position ?? row.position}
              cohortTotal={cohortTotal}
              classMean={classMean}
              subjectBenchmarks={benchmarks}
              prevSubjectMap={prevSubjectMap}
              prevOverall={prevRow?.overall ?? null}
              modeLabel={modeLabel}
              examNames={rel.exams}
              showFees
            />
          );
        })}
      </div>,
      false,
    );
  };

  const handleOpenFullPacket = (rel: GradeRelease) => {
    const scopedClasses = safeClassesForRelease(rel);
    const comp = computeCohortRows(school, scopedClasses, rel.exams);
    const prevNames = getPreviousExamNames(school, rel.exams);
    const prevComp = prevNames.length
      ? computeCohortRows(school, scopedClasses, prevNames)
      : null;
    const benchmarks = computeSubjectBenchmarks(comp.rows, comp.subjects);
    const valid = comp.rows.filter((r) => r.overall !== null);
    const cohortMean = valid.length
      ? valid.reduce((a, r) => a + (r.overall || 0), 0) / valid.length
      : 0;
    const modeLabel = rel.mode === 'combined' ? `${rel.term} Combined Assessments` : rel.exam;

    openPrint(
      `Official Release Packet — ${rel.grade} (${systemLabel(rel.system)})`,
      <div>
        <ReleaseFormDocument
          school={school}
          gradeLabel={rel.grade}
          classNames={scopedClasses}
          system={rel.system}
          modeLabel={modeLabel}
          examNames={rel.exams}
          rows={comp.rows}
          subjects={comp.subjects}
          prevRows={prevComp?.rows}
          prevExamLabel={prevNames[0] || ''}
          missingCount={0}
          released
          releasedAt={rel.createdAt}
          releasedByName={rel.releasedByName || school.hoe.name}
          releasedByRole={rel.releasedByRole || 'HOE'}
        />
        <MeritListDocument
          school={school}
          title={`${rel.grade} - ${systemLabel(rel.system)} Merit List - ${modeLabel}`}
          subtitle={`${rel.term || ''} · Released ${new Date(rel.createdAt).toLocaleDateString()}`}
          rows={comp.rows}
          subjects={comp.subjects}
          system={rel.system}
          prevRows={prevComp?.rows}
          prevExamLabel={prevNames[0] || ''}
          cohortRows={comp.rows}
          gradeLabel={rel.grade}
          showClassCol={scopedClasses.length > 1}
        />
        <div className="print-page-break" />
        {comp.rows.map((row) => {
          const prevRow = prevComp?.rows.find((pr) => pr.student.adm === row.student.adm);
          const prevSubjectMap: Record<string, number | null> = {};
          prevRow?.subjectMarks.forEach((m) => {
            prevSubjectMap[m.sub] = m.pct;
          });
          return (
            <LearnerReportDocument
              key={`${row.className}-${row.student.adm}`}
              school={school}
              row={row}
              classTotal={valid.length || comp.rows.length}
              cohortPos={row.position}
              cohortTotal={valid.length || comp.rows.length}
              classMean={cohortMean}
              subjectBenchmarks={benchmarks}
              prevSubjectMap={prevSubjectMap}
              prevOverall={prevRow?.overall ?? null}
              modeLabel={modeLabel}
              examNames={rel.exams}
              showFees
            />
          );
        })}
      </div>,
      true,
    );
  };

  const handleDownloadCsv = (rel: GradeRelease, targetClasses: string[], label: string) => {
    const computed = computeCohortRows(school, targetClasses, rel.exams);
    const isCbc = rel.system === 'CBC';
    const scopedCohort = safeClassesForRelease(rel);
    const cohortComp =
      scopedCohort.length > targetClasses.length
        ? computeCohortRows(school, scopedCohort, rel.exams)
        : computed;
    const cohortMap = new Map(cohortComp.rows.map((cr) => [`${cr.className}|${cr.student.adm}`, cr]));
    const prevNames = getPreviousExamNames(school, rel.exams);
    const prevComp = prevNames.length ? computeCohortRows(school, targetClasses, prevNames) : null;
    const prevMap = new Map<string, number>();
    prevComp?.rows.forEach((pr) => {
      if (pr.overall !== null) prevMap.set(`${pr.className}|${pr.student.adm}`, pr.meanPoints);
    });
    const scored = computed.rows.filter((r) => r.overall !== null);
    const header = [
      'ADMNO',
      'NAME',
      'STR',
      ...(isCbc ? ['PATHWAY'] : []),
      ...computed.subjects.map((s) => `${s} (%)`),
      'SBJ',
      'TT MKS',
      'MN MKS',
      isCbc ? 'PL' : 'GRADE',
      'TT PTS',
      'MN PTS',
      prevNames[0] ? `DEV (vs ${prevNames[0]})` : 'DEV',
      'STR POS',
      'OVR POS',
      ...(isCbc ? ['PTH POS', 'STR PTH POS'] : []),
    ];
    const bodyRows = computed.rows.map((r) => {
      const prevPts = prevMap.get(`${r.className}|${r.student.adm}`);
      const dev =
        r.overall !== null && typeof prevPts === 'number'
          ? Number((r.meanPoints - prevPts).toFixed(4))
          : '';
      const cref = cohortMap.get(`${r.className}|${r.student.adm}`);
      return [
        r.student.adm,
        r.student.name,
        r.streamName,
        ...(isCbc ? [r.pathway] : []),
        ...r.subjectMarks.map((m) => (m.pct === null ? '' : m.pct)),
        r.recorded,
        r.recorded === 0 ? '' : r.total,
        r.overall === null ? '' : r.overall,
        r.grade,
        r.recorded === 0 ? '' : r.points,
        r.recorded === 0 ? '' : Number(r.meanPoints.toFixed(4)),
        dev,
        cref?.streamPos ?? r.streamPos,
        cref?.overallPos ?? r.overallPos,
        ...(isCbc ? [cref?.pathwayPos ?? r.pathwayPos, cref?.streamPathwayPos ?? r.streamPathwayPos] : []),
      ];
    });
    const subjMeans = computed.subjects.map((sub) => {
      const vals = computed.rows
        .map((r) => r.subjectMarks.find((m) => m.sub === sub)?.pct)
        .filter((v): v is number => v !== null && v !== undefined);
      return vals.length ? (vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(1) : '';
    });
    const classMeanExact = scored.length
      ? scored.reduce((a, r) => a + (r.overall || 0), 0) / scored.length
      : null;
    const summaryRow: Array<string | number> = [
      '',
      'MEAN / SUMMARY',
      label,
      ...(isCbc ? [''] : []),
      ...subjMeans,
      scored.length,
      scored.length ? (scored.reduce((a, r) => a + r.total, 0) / scored.length).toFixed(1) : '',
      classMeanExact === null ? '' : classMeanExact.toFixed(2),
      classMeanExact === null
        ? ''
        : computeGrade(Math.round(classMeanExact), computed.system, school.gradingScale),
      scored.length ? (scored.reduce((a, r) => a + r.points, 0) / scored.length).toFixed(1) : '',
      scored.length ? (scored.reduce((a, r) => a + r.meanPoints, 0) / scored.length).toFixed(4) : '',
      '',
      '',
      '',
      ...(isCbc ? ['', ''] : []),
    ];
    const safeLabel = label.replace(/[^a-zA-Z0-9_-]/g, '_');
    downloadCsv(`${school.code}_${safeLabel}_Released_Merit_List.csv`, [header, ...bodyRows, summaryRow]);
    toast('Released class merit list CSV downloaded.', 'success');
  };

  const title = isClassTeacher
    ? 'Released Learner Report Forms & Merit List'
    : 'Released Official Documents & Releasing Forms';

  const subtitle = isClassTeacher
    ? 'Published automatically when results are released — open or print your class report forms and broadsheet merit list.'
    : 'Official assessment release forms, merit list broadsheets, and assembled report packets ready for review and sign-off.';

  const handleOpenAllReleaseForms = () => {
    openPrint(
      `All Released Forms (${visibleReleases.length} Separate Releases)`,
      <div>
        {visibleReleases.map((rel, idx) => {
          const scopedClasses = safeClassesForRelease(rel);
          const comp = computeCohortRows(school, scopedClasses, rel.exams);
          const prevNames = getPreviousExamNames(school, rel.exams);
          const prevComp = prevNames.length
            ? computeCohortRows(school, scopedClasses, prevNames)
            : null;
          const modeLabel = rel.mode === 'combined' ? `${rel.term} Combined Assessments` : rel.exam;
          return (
            <ReleaseFormDocument
              key={rel.key}
              school={school}
              gradeLabel={rel.grade}
              classNames={scopedClasses}
              system={rel.system}
              modeLabel={modeLabel}
              examNames={rel.exams}
              rows={comp.rows}
              subjects={comp.subjects}
              prevRows={prevComp?.rows}
              prevExamLabel={prevNames[0] || ''}
              missingCount={0}
              released
              releasedAt={rel.createdAt}
              releasedByName={rel.releasedByName || school.hoe.name}
              releasedByRole={rel.releasedByRole || 'HOE'}
              compactBreakAfter={idx < visibleReleases.length - 1}
            />
          );
        })}
      </div>,
      true,
    );
  };

  return (
    <Panel
      title={title}
      subtitle={subtitle}
      actions={
        !isClassTeacher && visibleReleases.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => handleOpenReleaseMeritReport(visibleReleases[0], 'school')}
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Release Merit Report
            </Button>
            {visibleReleases.length > 1 && (
              <Button variant="secondary" size="sm" onClick={handleOpenAllReleaseForms}>
                <FileCheck2 className="h-3.5 w-3.5" />
                Print All Forms (Separate)
              </Button>
            )}
          </div>
        ) : undefined
      }
    >
      <DataTable
        headers={
          isClassTeacher
            ? ['Class', 'Assessment', 'Learners', 'Released', 'Documents']
            : ['Grade / Form', 'Curriculum', 'Assessment', 'Learners', 'Released', 'Documents']
        }
        numericCols={isClassTeacher ? [2] : [3]}
        rows={visibleReleases.map((r) => {
          const targetClasses = isClassTeacher ? targetClassesForTeacher(r) : r.classNames;
          const label = isClassTeacher ? targetClasses.join(', ') : r.grade;
          const assessmentLabel = r.mode === 'combined' ? `${r.term} Combined` : r.exam;
          const learnerCount = isClassTeacher
            ? targetClasses.reduce(
                (sum, cn) => sum + Object.keys(school.classes[cn]?.students || {}).length,
                0,
              )
            : r.learnerCount;
          const releasedDate = new Date(r.createdAt).toLocaleDateString();

          if (isClassTeacher) {
            return [
              <span key={`${r.key}-c`} className="font-medium text-[#0B1D2E]">
                {label}
              </span>,
              assessmentLabel,
              learnerCount,
              releasedDate,
              <div key={`${r.key}-act`} className="flex flex-wrap gap-1.5">
                <Button
                  size="sm"
                  onClick={() => handleOpenReportForms(r, targetClasses, label)}
                >
                  <FileText className="h-3.5 w-3.5" />
                  Report Forms
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => handleOpenMeritList(r, targetClasses, label)}
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  Merit List
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => handleDownloadCsv(r, targetClasses, label)}
                >
                  <Download className="h-3.5 w-3.5" />
                  CSV
                </Button>
              </div>,
            ];
          }

          return [
            <span key={`${r.key}-g`} className="font-medium text-[#0B1D2E]">
              {r.grade}
            </span>,
            systemLabel(r.system),
            assessmentLabel,
            r.learnerCount,
            releasedDate,
            <div key={`${r.key}-act`} className="flex flex-wrap gap-1.5">
              <Button size="sm" onClick={() => handleOpenReleaseForm(r)}>
                <FileCheck2 className="h-3.5 w-3.5" />
                Releasing Form
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => handleOpenMeritList(r, r.classNames, r.grade)}
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Merit List
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => handleOpenReleaseMeritReport(r, 'release')}
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Release Merit
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  const modeLabel =
                    r.mode === 'combined' ? `${r.term} Combined Assessments` : r.exam;
                  downloadReleaseMeritCsv(
                    school,
                    safeClassesForRelease(r),
                    r.exams,
                    modeLabel,
                    r.term,
                  );
                  toast('Release Merit Report CSV downloaded.', 'success');
                }}
              >
                <Download className="h-3.5 w-3.5" />
                CSV
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => handleOpenFullPacket(r)}
              >
                <FileText className="h-3.5 w-3.5" />
                Full Packet
              </Button>
            </div>,
          ];
        })}
      />
    </Panel>
  );
}

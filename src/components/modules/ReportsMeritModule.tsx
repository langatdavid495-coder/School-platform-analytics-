import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  FileCheck2,
  MessageSquare,
  Printer,
  Send,
  X,
} from 'lucide-react';
import {
  SmsTemplateMode,
  buildParentSmsMessage,
  cohortName,
  computeCohortRows,
  computeGrade,
  computeLearnerFeeBalance,
  computeSubjectBenchmarks,
  downloadCsv,
  downloadReleaseMeritCsv,
  estimateSmsUnits,
  getPreviousExamNames,
  groupClassesByCohortAndSystem,
  normalizeKenyaPhone,
  systemLabel,
} from '../../lib/grading';
import { appendAudit, getAccessibleClasses } from '../../lib/storage';
import { SchoolData, SessionIdentity, TERMS } from '../../types/kirwa';
import {
  LearnerReportDocument,
  MeritBroadsheetTable,
  MeritListDocument,
  ReleaseFormDocument,
  ReleaseMeritReportDocument,
} from '../PrintDocuments';
import { ReleasedDocumentsPanel } from '../ReleasedDocumentsPanel';
import {
  Button,
  DataTable,
  EmptyState,
  Field,
  PageHeader,
  Panel,
  inputCls,
  selectCls,
  useUI,
} from '../UI';

interface SmsQueueItem {
  key: string;
  adm: string;
  name: string;
  className: string;
  phone: string;
  message: string;
  chars: number;
  units: number;
  sent: boolean;
}

const SENT_LOG_KEY_PREFIX = 'kirwa_sms_sent_v1_';

function loadSentMap(schoolCode: string): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(SENT_LOG_KEY_PREFIX + schoolCode.toUpperCase());
    return raw ? (JSON.parse(raw) as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

function saveSentMap(schoolCode: string, map: Record<string, boolean>): void {
  try {
    localStorage.setItem(SENT_LOG_KEY_PREFIX + schoolCode.toUpperCase(), JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export function ReportsMeritModule({
  school,
  session,
  onUpdate,
}: {
  school: SchoolData;
  session: SessionIdentity;
  onUpdate: (next: SchoolData) => void;
}) {
  const { toast, openPrint } = useUI();
  const isHoe = ['HOE', 'HOS', 'PRINCIPAL', 'DEPUTY', 'HOD'].includes(session.role);
  const groups = useMemo(() => groupClassesByCohortAndSystem(school), [school]);
  const cohortKeys = Object.keys(groups);
  const cbcCohortKeys = cohortKeys.filter((k) => groups[k].system === 'CBC');
  const s844CohortKeys = cohortKeys.filter((k) => groups[k].system === '844');
  const classNames = useMemo(() => getAccessibleClasses(school, session), [school, session]);
  const examNames = useMemo(() => school.exams.map((e) => e.name), [school.exams]);
  const termList = useMemo(
    () => Array.from(new Set([...TERMS, ...school.exams.map((e) => e.term).filter(Boolean)])),
    [school.exams],
  );

  // Selection state
  const [selectedCohort, setSelectedCohort] = useState(cohortKeys[0] || '');
  const [selectedClass, setSelectedClass] = useState(classNames[0] || '');
  const [mode, setMode] = useState<'combined' | 'end'>('end');
  const [term, setTerm] = useState(school.profile.term || termList[0] || 'Term 1');
  const [exam, setExam] = useState(examNames[0] || '');
  const [oneAdm, setOneAdm] = useState('');

  // Enhanced report & SMS options
  const [showFeesOnReport, setShowFeesOnReport] = useState(true);
  const [closingDate, setClosingDate] = useState('');
  const [openingDate, setOpeningDate] = useState('');
  const [smsTemplate, setSmsTemplate] = useState<SmsTemplateMode>('standard');
  const [autoQueueOnRelease, setAutoQueueOnRelease] = useState(true);

  const [missingList, setMissingList] = useState<
    Array<{ cn: string; adm: string; name: string; sub: string; ex: string }>
  >([]);
  const [smsQueue, setSmsQueue] = useState<SmsQueueItem[]>([]);
  const [missingPhoneList, setMissingPhoneList] = useState<
    Array<{ adm: string; name: string; className: string }>
  >([]);
  const [sentMap, setSentMap] = useState<Record<string, boolean>>(() => loadSentMap(school.code));
  const [releasePreviewOpen, setReleasePreviewOpen] = useState(false);
  const [previewTab, setPreviewTab] = useState<'form' | 'report' | 'merit' | 'releaseMerit'>('form');
  const [previewAdm, setPreviewAdm] = useState('');

  const activeCohortKey = groups[selectedCohort] ? selectedCohort : cohortKeys[0] || '';
  const activeCohortObj = activeCohortKey ? groups[activeCohortKey] : null;
  const activeCohort = activeCohortObj?.grade || '';
  const activeCohortLabel = activeCohortObj?.label || '';
  const activeClass = school.classes[selectedClass] ? selectedClass : classNames[0] || '';
  const chosenExams = useMemo(() => {
    if (mode === 'end') return exam ? [exam] : [];
    return school.exams.filter((e) => e.term === term).map((e) => e.name);
  }, [mode, exam, school.exams, term]);
  const prevExams = useMemo(
    () => getPreviousExamNames(school, chosenExams),
    [school, chosenExams],
  );
  const prevExamLabel = prevExams[0] || '';
  const modeLabel = mode === 'end' ? exam || 'End-Term Exam' : `${term} Combined Assessments`;
  const classLearners = activeClass ? Object.values(school.classes[activeClass]?.students || {}) : [];

  // Live class merit broadsheet computation (visible to CT, HOD, HOE, etc.)
  const liveClassMerit = useMemo(() => {
    if (!activeClass || chosenExams.length === 0) return null;
    const current = computeCohortRows(school, [activeClass], chosenExams);
    const prev = prevExams.length ? computeCohortRows(school, [activeClass], prevExams) : null;
    const clsSys = school.classes[activeClass]?.system;
    const gradeTag = cohortName(activeClass);
    const sameGradeClasses = Object.keys(school.classes).filter(
      (cn) => school.classes[cn].system === clsSys && cohortName(cn) === gradeTag,
    );
    const cohort =
      sameGradeClasses.length > 1
        ? computeCohortRows(school, sameGradeClasses, chosenExams)
        : current;
    return { ...current, prevRows: prev?.rows, cohortRows: cohort.rows, gradeLabel: gradeTag };
  }, [activeClass, chosenExams, prevExams, school]);

  // Cohort preview computation for HOD / HOE Release Preview Modal (strictly one grade + one curriculum)
  const releaseCohortData = useMemo(() => {
    const cns = activeCohortObj?.classNames || [];
    if (cns.length === 0 || chosenExams.length === 0) return null;
    const current = computeCohortRows(school, cns, chosenExams);
    const prev = prevExams.length ? computeCohortRows(school, cns, prevExams) : null;
    const benchmarks = computeSubjectBenchmarks(current.rows, current.subjects);
    const valid = current.rows.filter((r) => r.overall !== null);
    const cohortMean = valid.length
      ? valid.reduce((a, r) => a + (r.overall || 0), 0) / valid.length
      : 0;
    const phonesReady = current.rows.filter((r) => Boolean(r.student.parentPhone?.trim())).length;
    return {
      classNames: cns,
      ...current,
      prevRows: prev?.rows,
      benchmarks,
      cohortMean,
      validCount: valid.length,
      phonesReady,
    };
  }, [activeCohortObj, chosenExams, prevExams, school]);

  function findMissing(cns: string[], exs: string[]) {
    const out: Array<{ cn: string; adm: string; name: string; sub: string; ex: string }> = [];
    cns.forEach((cn) => {
      const cls = school.classes[cn];
      if (!cls) return;
      Object.values(cls.students).forEach((st) => {
        cls.subjects.forEach((sub) => {
          exs.forEach((ex) => {
            if (!st.marks?.[ex]?.[sub]) {
              out.push({ cn, adm: st.adm, name: st.name, sub, ex });
            }
          });
        });
      });
    });
    return out;
  }

  function buildQueueForClasses(
    sourceSchool: SchoolData,
    targetClassNames: string[],
    templateOverride?: SmsTemplateMode,
  ): { queue: SmsQueueItem[]; missingPhones: Array<{ adm: string; name: string; className: string }> } {
    const tpl = templateOverride || smsTemplate;
    const queue: SmsQueueItem[] = [];
    const missingPhones: Array<{ adm: string; name: string; className: string }> = [];
    const currentSent = loadSentMap(sourceSchool.code);

    const firstClsObj = sourceSchool.classes[targetClassNames[0]];
    if (!firstClsObj) return { queue, missingPhones };

    const targetCohortName = cohortName(targetClassNames[0]);
    const cohortNames = Object.keys(sourceSchool.classes).filter(
      (cn) =>
        sourceSchool.classes[cn].system === firstClsObj.system &&
        cohortName(cn) === targetCohortName,
    );
    const cohortComputed = computeCohortRows(sourceSchool, cohortNames, chosenExams);
    const cohortValidCount = cohortComputed.rows.filter((x) => x.overall !== null).length || 1;
    const prevCohortComputed = prevExams.length
      ? computeCohortRows(sourceSchool, cohortNames, prevExams)
      : null;

    targetClassNames.forEach((cn) => {
      const classComputed = computeCohortRows(sourceSchool, [cn], chosenExams);
      const valid = classComputed.rows.filter((r) => r.overall !== null);
      const classMean = valid.length
        ? valid.reduce((a, r) => a + (r.overall || 0), 0) / valid.length
        : 0;

      valid.forEach((r) => {
        if (!r.student.parentPhone?.trim()) {
          missingPhones.push({ adm: r.student.adm, name: r.student.name, className: cn });
          return;
        }
        const cohortRow = cohortComputed.rows.find(
          (cr) => cr.student.adm === r.student.adm && cr.className === r.className,
        );
        const prevRow = prevCohortComputed?.rows.find(
          (pr) => pr.student.adm === r.student.adm && pr.className === r.className,
        );
        const att = sourceSchool.attendance.filter((a) => a.adm === r.student.adm);
        const present = att.filter((a) => a.status === 'Present' || a.status === 'Late').length;
        const fee = computeLearnerFeeBalance(sourceSchool, r.student.adm, cn);

        const message = buildParentSmsMessage({
          schoolName: sourceSchool.profile.name,
          schoolPhone: sourceSchool.profile.phone,
          studentName: r.student.name,
          adm: r.student.adm,
          assessmentLabel: modeLabel,
          row: r,
          classPos: typeof r.position === 'number' ? r.position : 1,
          classTotal: valid.length,
          cohortPos: typeof cohortRow?.position === 'number' ? cohortRow.position : 1,
          cohortTotal: cohortValidCount,
          classMean,
          prevOverall: prevRow?.overall ?? null,
          feeBalance: fee.scheduled > 0 ? fee.balance : null,
          attendanceSummary: att.length ? `${present}/${att.length} days present` : undefined,
          nextTermDate: openingDate || undefined,
          gradingScale: sourceSchool.gradingScale,
          template: tpl,
        });

        const { chars, units } = estimateSmsUnits(message);
        const key = `${modeLabel}|${cn}|${r.student.adm}`;
        queue.push({
          key,
          adm: r.student.adm,
          name: r.student.name,
          className: cn,
          phone: r.student.parentPhone,
          message,
          chars,
          units,
          sent: Boolean(currentSent[key]),
        });
      });
    });

    return { queue, missingPhones };
  }

  function handleCheckMissing() {
    const cns = activeCohortObj?.classNames || [];
    if (cns.length === 0 || chosenExams.length === 0) {
      toast('Select a cohort and an assessment or term first.', 'error');
      return;
    }
    const miss = findMissing(cns, chosenExams);
    setMissingList(miss);
    if (miss.length === 0) {
      toast('No missing marks found. Ready to release.', 'success');
    } else {
      toast(`${miss.length} missing subject mark(s) found.`, 'error');
    }
  }

  function handleReleaseGrade() {
    if (!activeCohortObj || activeCohortObj.classNames.length === 0 || chosenExams.length === 0) {
      toast('Select a grade/form cohort and assessment first.', 'error');
      return;
    }
    const cns = activeCohortObj.classNames;
    const systems = new Set(cns.map((cn) => school.classes[cn]?.system));
    if (systems.size > 1) {
      toast('A release cannot mix CBC/CBE and 8-4-4 classes.', 'error');
      return;
    }
    const miss = findMissing(cns, chosenExams);
    setMissingList(miss);
    if (miss.length > 0) {
      toast(`Cannot release: ${miss.length} missing mark(s) must be entered first.`, 'error');
      return;
    }
    const computed = computeCohortRows(school, cns, chosenExams);
    if (computed.rows.length === 0) {
      toast('No learners registered in this cohort.', 'error');
      return;
    }

    const key = `${activeCohortObj.grade}|${activeCohortObj.system}|${mode}|${mode === 'combined' ? term : exam}`;
    const rec = {
      key,
      grade: activeCohort,
      classNames: cns,
      system: computed.system,
      mode,
      term,
      exam,
      exams: chosenExams,
      learnerCount: computed.rows.length,
      createdAt: new Date().toISOString(),
      releasedByName: session.name,
      releasedByRole: session.role,
    };
    const nextReleases = [...school.gradeReleases.filter((r) => r.key !== key), rec];
    const nextExams = school.exams.map((e) =>
      chosenExams.includes(e.name)
        ? {
            ...e,
            released: true,
            releaseDate: new Date().toLocaleString(),
            releasedClasses: Array.from(new Set([...(e.releasedClasses || []), ...cns])),
          }
        : e,
    );
    const next = appendAudit(
      { ...school, gradeReleases: nextReleases, exams: nextExams },
      session,
      'Released grade merit list',
      `${activeCohortLabel} · ${modeLabel}`,
    );
    onUpdate(next);

    if (autoQueueOnRelease) {
      const built = buildQueueForClasses(next, cns);
      setSmsQueue(built.queue);
      setMissingPhoneList(built.missingPhones);
      toast(
        `Released ${activeCohortLabel} & auto-prepared ${built.queue.length} parent SMS message(s).`,
        'success',
      );
    } else {
      toast(`Released official results for ${activeCohortLabel}.`, 'success');
    }

    const prevComputed = prevExams.length
      ? computeCohortRows(school, cns, prevExams)
      : null;
    const benchmarks = computeSubjectBenchmarks(computed.rows, computed.subjects);
    const valid = computed.rows.filter((r) => r.overall !== null);
    const cohortMean = valid.length
      ? valid.reduce((a, r) => a + (r.overall || 0), 0) / valid.length
      : 0;
    const releasedAtIso = rec.createdAt;
    const queuedSummary = autoQueueOnRelease ? buildQueueForClasses(next, cns) : null;
    const smsUnitsSum = queuedSummary
      ? queuedSummary.queue.reduce((sum, q) => sum + q.units, 0)
      : undefined;

    setReleasePreviewOpen(false);
    openPrint(
      `Official Release Packet — ${activeCohortLabel}`,
      <div>
        <ReleaseFormDocument
          school={next}
          gradeLabel={activeCohort}
          classNames={cns}
          system={computed.system}
          modeLabel={modeLabel}
          examNames={chosenExams}
          rows={computed.rows}
          subjects={computed.subjects}
          prevRows={prevComputed?.rows}
          prevExamLabel={prevExamLabel}
          missingCount={0}
          released
          releasedAt={releasedAtIso}
          releasedByName={session.name}
          releasedByRole={session.role}
          closingDate={closingDate}
          openingDate={openingDate}
          smsReadyCount={queuedSummary?.queue.length}
          smsUnitsTotal={smsUnitsSum}
        />
        <MeritListDocument
          school={next}
          title={`Official ${systemLabel(computed.system)} Merit List`}
          subtitle={`${activeCohort} · ${modeLabel} · Released ${new Date().toLocaleDateString()}`}
          rows={computed.rows}
          subjects={computed.subjects}
          system={computed.system}
          prevRows={prevComputed?.rows}
          prevExamLabel={prevExamLabel}
        />
        <div className="print-page-break" />
        {computed.rows.map((row) => {
          const prevRow = prevComputed?.rows.find((pr) => pr.student.adm === row.student.adm);
          const prevSubjectMap: Record<string, number | null> = {};
          prevRow?.subjectMarks.forEach((m) => {
            prevSubjectMap[m.sub] = m.pct;
          });
          return (
            <LearnerReportDocument
              key={`${row.className}-${row.student.adm}`}
              school={next}
              row={row}
              classTotal={valid.length || computed.rows.length}
              cohortPos={row.position}
              cohortTotal={valid.length || computed.rows.length}
              classMean={cohortMean}
              subjectBenchmarks={benchmarks}
              prevSubjectMap={prevSubjectMap}
              prevOverall={prevRow?.overall ?? null}
              modeLabel={modeLabel}
              examNames={chosenExams}
              showFees={showFeesOnReport}
              closingDate={closingDate}
              openingDate={openingDate}
            />
          );
        })}
      </div>,
      true,
    );
  }

  function handleOpenReleasePreview(
    startTab: 'form' | 'report' | 'merit' | 'releaseMerit' = 'form',
  ) {
    const cns = activeCohortObj?.classNames || [];
    if (cns.length === 0 || chosenExams.length === 0) {
      toast('Select a grade cohort and an assessment or term first.', 'error');
      return;
    }
    const miss = findMissing(cns, chosenExams);
    setMissingList(miss);
    setPreviewTab(startTab);
    setPreviewAdm('');
    setReleasePreviewOpen(true);
  }

  function handlePrintReleaseMeritReport(scope: 'school' | 'cohort' = 'school') {
    if (chosenExams.length === 0) {
      toast('Select an assessment or term first.', 'error');
      return;
    }
    const targetClasses =
      scope === 'cohort' && activeCohortObj?.classNames.length
        ? activeCohortObj.classNames
        : classNames;
    if (targetClasses.length === 0) {
      toast('No classes available for Release Merit Report.', 'error');
      return;
    }
    openPrint(
      `Release Merit Report — ${scope === 'cohort' ? activeCohortLabel : 'All Classes'} — ${modeLabel}`,
      <ReleaseMeritReportDocument
        school={school}
        classNames={targetClasses}
        examNames={chosenExams}
        modeLabel={modeLabel}
        termLabel={mode === 'combined' ? term : school.profile.term}
        preparedByName={session.name}
        preparedByRole={session.role}
        released={school.gradeReleases.some(
          (r) =>
            r.mode === mode &&
            (mode === 'combined' ? r.term === term : r.exam === exam),
        )}
      />,
      true,
    );
  }

  function handleExportReleaseMeritCsv(scope: 'school' | 'cohort' = 'school') {
    if (chosenExams.length === 0) {
      toast('Select an assessment or term first.', 'error');
      return;
    }
    const targetClasses =
      scope === 'cohort' && activeCohortObj?.classNames.length
        ? activeCohortObj.classNames
        : classNames;
    if (targetClasses.length === 0) {
      toast('No classes available to export.', 'error');
      return;
    }
    downloadReleaseMeritCsv(
      school,
      targetClasses,
      chosenExams,
      modeLabel,
      mode === 'combined' ? term : school.profile.term,
    );
    toast('Release Merit Report CSV downloaded (all sections included).', 'success');
  }

  function handleAssembleAndPrintFullPacket() {
    const cns =
      isHoe && activeCohortObj?.classNames.length
        ? activeCohortObj.classNames
        : activeClass
          ? [activeClass]
          : [];
    if (cns.length === 0 || chosenExams.length === 0) {
      toast('Select a class or grade cohort and assessment first.', 'error');
      return;
    }
    const computed = computeCohortRows(school, cns, chosenExams);
    if (computed.rows.length === 0) {
      toast('No learners registered in this selection.', 'error');
      return;
    }
    const miss = findMissing(cns, chosenExams);
    setMissingList(miss);
    const prevComputed = prevExams.length ? computeCohortRows(school, cns, prevExams) : null;
    const benchmarks = computeSubjectBenchmarks(computed.rows, computed.subjects);
    const valid = computed.rows.filter((r) => r.overall !== null);
    const cohortMean = valid.length
      ? valid.reduce((a, r) => a + (r.overall || 0), 0) / valid.length
      : 0;
    const gradeLabel = isHoe && activeCohortObj?.classNames.length ? activeCohortObj.grade : activeClass;
    const existingRelease = school.gradeReleases.find(
      (r) =>
        r.grade === gradeLabel &&
        r.system === computed.system &&
        r.mode === mode &&
        (mode === 'combined' ? r.term === term : r.exam === exam),
    );

    openPrint(
      `Assembled Report Forms & Releasing Form — ${gradeLabel}`,
      <div>
        <ReleaseFormDocument
          school={school}
          gradeLabel={gradeLabel}
          classNames={cns}
          system={computed.system}
          modeLabel={modeLabel}
          examNames={chosenExams}
          rows={computed.rows}
          subjects={computed.subjects}
          prevRows={prevComputed?.rows}
          prevExamLabel={prevExamLabel}
          missingCount={miss.length}
          released={Boolean(existingRelease)}
          releasedAt={existingRelease?.createdAt || new Date().toISOString()}
          releasedByName={session.name}
          releasedByRole={session.role}
          closingDate={closingDate}
          openingDate={openingDate}
        />
        <MeritListDocument
          school={school}
          title={`${systemLabel(computed.system)} Merit List Broadsheet`}
          subtitle={`${gradeLabel} · ${modeLabel}`}
          rows={computed.rows}
          subjects={computed.subjects}
          system={computed.system}
          prevRows={prevComputed?.rows}
          prevExamLabel={prevExamLabel}
          showClassCol={cns.length > 1}
        />
        <div className="print-page-break" />
        {computed.rows.map((row) => {
          const prevRow = prevComputed?.rows.find((pr) => pr.student.adm === row.student.adm);
          const prevSubjectMap: Record<string, number | null> = {};
          prevRow?.subjectMarks.forEach((m) => {
            prevSubjectMap[m.sub] = m.pct;
          });
          return (
            <LearnerReportDocument
              key={`${row.className}-${row.student.adm}`}
              school={school}
              row={row}
              classTotal={valid.length || computed.rows.length}
              cohortPos={row.position}
              cohortTotal={valid.length || computed.rows.length}
              classMean={cohortMean}
              subjectBenchmarks={benchmarks}
              prevSubjectMap={prevSubjectMap}
              prevOverall={prevRow?.overall ?? null}
              modeLabel={modeLabel}
              examNames={chosenExams}
              showFees={showFeesOnReport}
              closingDate={closingDate}
              openingDate={openingDate}
            />
          );
        })}
      </div>,
      true,
    );
    toast(`Assembled ${computed.rows.length} report form(s) & releasing form.`, 'success');
  }

  function handlePrintReleaseFormOnly() {
    const cns =
      isHoe && activeCohortObj?.classNames.length
        ? activeCohortObj.classNames
        : activeClass
          ? [activeClass]
          : [];
    if (cns.length === 0 || chosenExams.length === 0) {
      toast('Select a grade cohort and assessment first.', 'error');
      return;
    }
    const computed = computeCohortRows(school, cns, chosenExams);
    const miss = findMissing(cns, chosenExams);
    setMissingList(miss);
    const prevComputed = prevExams.length ? computeCohortRows(school, cns, prevExams) : null;
    const gradeLabel = isHoe && activeCohortObj?.classNames.length ? activeCohortObj.grade : activeClass;
    const existingRelease = school.gradeReleases.find(
      (r) =>
        r.grade === gradeLabel &&
        r.system === computed.system &&
        r.mode === mode &&
        (mode === 'combined' ? r.term === term : r.exam === exam),
    );
    openPrint(
      `Official Releasing Form — ${gradeLabel} (${systemLabel(computed.system)})`,
      <ReleaseFormDocument
        school={school}
        gradeLabel={gradeLabel}
        classNames={cns}
        system={computed.system}
        modeLabel={modeLabel}
        examNames={chosenExams}
        rows={computed.rows}
        subjects={computed.subjects}
        prevRows={prevComputed?.rows}
        prevExamLabel={prevExamLabel}
        missingCount={miss.length}
        released={Boolean(existingRelease)}
        releasedAt={existingRelease?.createdAt || new Date().toISOString()}
        releasedByName={session.name}
        releasedByRole={session.role}
        closingDate={closingDate}
        openingDate={openingDate}
        compactBreakAfter={false}
      />,
      true,
    );
  }

  function handleAssembleAllSeparateReleaseForms() {
    if (cohortKeys.length === 0 || chosenExams.length === 0) {
      toast('Select an assessment or term first.', 'error');
      return;
    }
    const sections = cohortKeys
      .map((key) => {
        const grp = groups[key];
        const comp = computeCohortRows(school, grp.classNames, chosenExams);
        if (comp.rows.length === 0) return null;
        const miss = findMissing(grp.classNames, chosenExams);
        const prevComp = prevExams.length
          ? computeCohortRows(school, grp.classNames, prevExams)
          : null;
        const existingRelease = school.gradeReleases.find(
          (r) =>
            r.grade === grp.grade &&
            r.system === grp.system &&
            r.mode === mode &&
            (mode === 'combined' ? r.term === term : r.exam === exam),
        );
        return { grp, comp, miss, prevComp, existingRelease };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    if (sections.length === 0) {
      toast('No learners registered in any grade cohort yet.', 'error');
      return;
    }

    openPrint(
      `All Separate Releasing Forms (${sections.length} Cohorts · ${modeLabel})`,
      <div>
        {sections.map(({ grp, comp, miss, prevComp, existingRelease }, idx) => (
          <div key={grp.key}>
            <ReleaseFormDocument
              school={school}
              gradeLabel={grp.grade}
              classNames={grp.classNames}
              system={grp.system}
              modeLabel={modeLabel}
              examNames={chosenExams}
              rows={comp.rows}
              subjects={comp.subjects}
              prevRows={prevComp?.rows}
              prevExamLabel={prevExamLabel}
              missingCount={miss.length}
              released={Boolean(existingRelease)}
              releasedAt={existingRelease?.createdAt || new Date().toISOString()}
              releasedByName={existingRelease?.releasedByName || session.name}
              releasedByRole={existingRelease?.releasedByRole || session.role}
              closingDate={closingDate}
              openingDate={openingDate}
              compactBreakAfter={true}
            />
            <MeritListDocument
              school={school}
              title={`${grp.grade} · ${systemLabel(grp.system)} Merit List`}
              subtitle={`${grp.classNames.join(', ')} · ${modeLabel}`}
              rows={comp.rows}
              subjects={comp.subjects}
              system={grp.system}
              prevRows={prevComp?.rows}
              prevExamLabel={prevExamLabel}
              showClassCol={grp.classNames.length > 1}
            />
            {idx < sections.length - 1 && <div className="print-page-break" />}
          </div>
        ))}
      </div>,
      true,
    );
    toast(
      `Generated ${sections.length} separate releasing form(s) (8-4-4 & CBC kept strictly separate).`,
      'success',
    );
  }

  function handlePrintClassMerit() {
    if (!activeClass || chosenExams.length === 0) {
      toast('Select a class and assessment.', 'error');
      return;
    }
    const computed = computeCohortRows(school, [activeClass], chosenExams);
    if (computed.rows.length === 0) {
      toast('No learners in this class.', 'error');
      return;
    }
    const prevComputed = prevExams.length
      ? computeCohortRows(school, [activeClass], prevExams)
      : null;
    const clsSys = school.classes[activeClass]?.system;
    const gradeTag = cohortName(activeClass);
    const sameGradeClasses = Object.keys(school.classes).filter(
      (cn) => school.classes[cn].system === clsSys && cohortName(cn) === gradeTag,
    );
    const cohortComp =
      sameGradeClasses.length > 1
        ? computeCohortRows(school, sameGradeClasses, chosenExams)
        : computed;
    openPrint(
      `Class Merit List — ${activeClass}`,
      <MeritListDocument
        school={school}
        title={`${gradeTag} - ${activeClass} - ${modeLabel}`}
        subtitle={`${systemLabel(computed.system)} · ${school.profile.term}`}
        rows={computed.rows}
        subjects={computed.subjects}
        system={computed.system}
        prevRows={prevComputed?.rows}
        prevExamLabel={prevExamLabel}
        cohortRows={cohortComp.rows}
        gradeLabel={gradeTag}
        showClassCol={false}
      />,
      true,
    );
  }

  function handleExportMeritCsv(scope: 'class' | 'cohort' = 'class') {
    const cns =
      scope === 'cohort' && isHoe && activeCohortObj?.classNames.length
        ? activeCohortObj.classNames
        : activeClass
          ? [activeClass]
          : [];
    if (!cns.length || !chosenExams.length) {
      toast('Select a class or cohort and assessment first.', 'error');
      return;
    }
    const computed = computeCohortRows(school, cns, chosenExams);
    const isCbc = computed.system === 'CBC';
    const clsSys = school.classes[cns[0]]?.system;
    const gradeTag = cohortName(cns[0]);
    const sameGradeClasses = Object.keys(school.classes).filter(
      (cn) => school.classes[cn].system === clsSys && cohortName(cn) === gradeTag,
    );
    const cohortComp =
      scope === 'cohort' || sameGradeClasses.length <= 1
        ? computed
        : computeCohortRows(school, sameGradeClasses, chosenExams);
    const cohortMap = new Map(cohortComp.rows.map((cr) => [`${cr.className}|${cr.student.adm}`, cr]));

    const prevComputed = prevExams.length ? computeCohortRows(school, cns, prevExams) : null;
    const prevMap = new Map<string, number>();
    prevComputed?.rows.forEach((pr) => {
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
      prevExamLabel ? `DEV (vs ${prevExamLabel})` : 'DEV',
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
    const classTotalMean = scored.length
      ? (scored.reduce((a, r) => a + r.total, 0) / scored.length).toFixed(1)
      : '';
    const classPtsMean = scored.length
      ? (scored.reduce((a, r) => a + r.meanPoints, 0) / scored.length).toFixed(4)
      : '';

    const summaryRow: Array<string | number> = [
      '',
      'MEAN / SUMMARY',
      scope === 'cohort' ? activeCohortLabel || activeCohort : activeClass,
      ...(isCbc ? [''] : []),
      ...subjMeans,
      scored.length,
      classTotalMean,
      classMeanExact === null ? '' : classMeanExact.toFixed(2),
      classMeanExact === null
        ? ''
        : computeGrade(Math.round(classMeanExact), computed.system, school.gradingScale),
      scored.length ? (scored.reduce((a, r) => a + r.points, 0) / scored.length).toFixed(1) : '',
      classPtsMean,
      '',
      '',
      '',
      ...(isCbc ? ['', ''] : []),
    ];

    const label = (scope === 'cohort' ? activeCohort : activeClass).replace(/[^a-zA-Z0-9_-]/g, '_');
    downloadCsv(`${school.code}_${label}_Merit_List.csv`, [header, ...bodyRows, summaryRow]);
    toast('CBE/CBC-aligned merit list CSV downloaded (ready for Excel).', 'success');
  }

  function handlePrintReports(singleAdm?: string) {
    if (!activeClass || chosenExams.length === 0) {
      toast('Select a class and assessment first.', 'error');
      return;
    }
    const clsObj = school.classes[activeClass];
    const computed = computeCohortRows(school, [activeClass], chosenExams);
    const targets = singleAdm
      ? computed.rows.filter((r) => r.student.adm === singleAdm)
      : computed.rows;
    if (targets.length === 0) {
      toast('No matching learner found.', 'error');
      return;
    }

    const activeCohortTag = cohortName(activeClass);
    const sameSystemCohortClasses = Object.keys(school.classes).filter(
      (cn) =>
        school.classes[cn].system === clsObj?.system &&
        cohortName(cn) === activeCohortTag,
    );
    const cohortComputed = computeCohortRows(school, sameSystemCohortClasses, chosenExams);
    const cohortTotal = cohortComputed.rows.filter((r) => r.overall !== null).length || computed.rows.length;
    const validClass = computed.rows.filter((r) => r.overall !== null);
    const classMean = validClass.length
      ? validClass.reduce((a, r) => a + (r.overall || 0), 0) / validClass.length
      : 0;
    const subjectBenchmarks = computeSubjectBenchmarks(computed.rows, computed.subjects);
    const prevComputed = prevExams.length
      ? computeCohortRows(school, [activeClass], prevExams)
      : null;

    openPrint(
      singleAdm
        ? `Report Form — ${targets[0].student.name}`
        : `Class Report Forms — ${activeClass}`,
      <div>
        {targets.map((row) => {
          const cohortRow = cohortComputed.rows.find(
            (cr) => cr.student.adm === row.student.adm && cr.className === row.className,
          );
          const prevRow = prevComputed?.rows.find((pr) => pr.student.adm === row.student.adm);
          const prevSubjectMap: Record<string, number | null> = {};
          prevRow?.subjectMarks.forEach((m) => {
            prevSubjectMap[m.sub] = m.pct;
          });

          return (
            <LearnerReportDocument
              key={row.student.adm}
              school={school}
              row={row}
              classTotal={validClass.length || computed.rows.length}
              cohortPos={cohortRow?.position}
              cohortTotal={cohortTotal}
              classMean={classMean}
              subjectBenchmarks={subjectBenchmarks}
              prevSubjectMap={prevSubjectMap}
              prevOverall={prevRow?.overall ?? null}
              modeLabel={modeLabel}
              examNames={chosenExams}
              showFees={showFeesOnReport}
              closingDate={closingDate}
              openingDate={openingDate}
            />
          );
        })}
      </div>,
    );
  }

  function handleBuildSms(scope: 'class' | 'cohort', tplOverride?: SmsTemplateMode) {
    const targetClasses =
      scope === 'cohort' && isHoe && activeCohortObj?.classNames.length
        ? activeCohortObj.classNames
        : activeClass
          ? [activeClass]
          : [];
    if (targetClasses.length === 0 || chosenExams.length === 0) {
      toast('Select a class/cohort and assessment first.', 'error');
      return;
    }
    const { queue, missingPhones } = buildQueueForClasses(school, targetClasses, tplOverride);
    setSmsQueue(queue);
    setMissingPhoneList(missingPhones);
    if (queue.length === 0) {
      toast('No learners with both parent phone numbers and recorded marks found.', 'info');
    } else {
      const units = queue.reduce((sum, x) => sum + x.units, 0);
      toast(`Prepared ${queue.length} SMS message(s) (~${units} SMS unit${units === 1 ? '' : 's'}).`, 'success');
    }
  }

  function markItemSent(itemKey: string, nextVal: boolean) {
    const updated = { ...sentMap, [itemKey]: nextVal };
    setSentMap(updated);
    saveSentMap(school.code, updated);
    setSmsQueue((prev) => prev.map((it) => (it.key === itemKey ? { ...it, sent: nextVal } : it)));
  }

  function handleExportBulkSmsCsv() {
    if (smsQueue.length === 0) return;
    downloadCsv(`${school.code}_Parent_SMS_Bulk.csv`, [
      ['Phone', 'Learner', 'ADM', 'Class', 'Message', 'SMS Units', 'Status'],
      ...smsQueue.map((it) => [
        normalizeKenyaPhone(it.phone) || it.phone,
        it.name,
        it.adm,
        it.className,
        it.message,
        it.units,
        it.sent ? 'Sent' : 'Pending',
      ]),
    ]);
    onUpdate(
      appendAudit(
        school,
        session,
        'Exported bulk SMS CSV',
        `${smsQueue.length} message(s) · ${modeLabel}`,
      ),
    );
    toast('Bulk SMS CSV ready for Africa’s Talking / AdvantaSMS / TextSMS.', 'success');
  }

  function handleCopyAllMessages() {
    if (smsQueue.length === 0) return;
    const text = smsQueue
      .map((it) => `[${it.name} · ${it.phone}]\n${it.message}`)
      .join('\n\n---\n\n');
    navigator.clipboard?.writeText(text);
    toast(`Copied all ${smsQueue.length} messages.`, 'success');
  }

  const totalUnits = smsQueue.reduce((sum, it) => sum + it.units, 0);
  const sentCount = smsQueue.filter((it) => it.sent).length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reports, Merit Lists & Auto-SMS"
        description="Generate executive A4 report forms with class averages, ranks & trends, release official results, and dispatch parent SMS/WhatsApp alerts."
      />

      {classNames.length === 0 ? (
        <EmptyState
          title="No classes available"
          description="Register classes and enter marks before generating reports."
        />
      ) : (
        <>
          <Panel title="Report & Release Settings">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {isHoe && cohortKeys.length > 0 && (
                <Field label="Grade / Form Cohort (By Curriculum)">
                  <select
                    className={selectCls}
                    value={activeCohortKey}
                    onChange={(e) => {
                      const nextKey = e.target.value;
                      setSelectedCohort(nextKey);
                      const firstCls = groups[nextKey]?.classNames[0];
                      if (firstCls) setSelectedClass(firstCls);
                    }}
                  >
                    {s844CohortKeys.length > 0 && (
                      <optgroup label="8-4-4 Curriculum (Separate)">
                        {s844CohortKeys.map((k) => {
                          const g = groups[k];
                          return (
                            <option key={k} value={k}>
                              {g.grade} · 8-4-4 ({g.classNames.length} stream
                              {g.classNames.length === 1 ? '' : 's'})
                            </option>
                          );
                        })}
                      </optgroup>
                    )}
                    {cbcCohortKeys.length > 0 && (
                      <optgroup label="CBC / CBE Curriculum (Separate)">
                        {cbcCohortKeys.map((k) => {
                          const g = groups[k];
                          return (
                            <option key={k} value={k}>
                              {g.grade} · CBC / CBE ({g.classNames.length} stream
                              {g.classNames.length === 1 ? '' : 's'})
                            </option>
                          );
                        })}
                      </optgroup>
                    )}
                  </select>
                </Field>
              )}
              <Field label="Class / Stream">
                <select
                  className={selectCls}
                  value={activeClass}
                  onChange={(e) => setSelectedClass(e.target.value)}
                >
                  {classNames.map((cn) => (
                    <option key={cn}>{cn}</option>
                  ))}
                </select>
              </Field>
              <Field label="Report Format">
                <select
                  className={selectCls}
                  value={mode}
                  onChange={(e) => setMode(e.target.value as 'combined' | 'end')}
                >
                  <option value="end">Single Examination</option>
                  <option value="combined">Combined Term Average</option>
                </select>
              </Field>
              {mode === 'end' ? (
                <Field label="Assessment">
                  <select
                    className={selectCls}
                    value={exam}
                    onChange={(e) => setExam(e.target.value)}
                  >
                    <option value="">Select assessment</option>
                    {examNames.map((n) => (
                      <option key={n}>{n}</option>
                    ))}
                  </select>
                </Field>
              ) : (
                <Field label="Term">
                  <select
                    className={selectCls}
                    value={term}
                    onChange={(e) => setTerm(e.target.value)}
                  >
                    {termList.map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </select>
                </Field>
              )}
            </div>

            <div className="mt-3 grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 sm:grid-cols-3">
              <Field label="Closing Date (optional)">
                <input
                  className={inputCls}
                  type="date"
                  value={closingDate}
                  onChange={(e) => setClosingDate(e.target.value)}
                />
              </Field>
              <Field label="Next Term Opening Date (optional)">
                <input
                  className={inputCls}
                  type="date"
                  value={openingDate}
                  onChange={(e) => setOpeningDate(e.target.value)}
                />
              </Field>
              <div className="flex flex-col justify-end gap-2 pb-1 text-xs text-slate-700">
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={showFeesOnReport}
                    onChange={(e) => setShowFeesOnReport(e.target.checked)}
                    className="h-4 w-4 accent-[#0F627A]"
                  />
                  Show fee balance on report forms
                </label>
                {isHoe && (
                  <label className="flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={autoQueueOnRelease}
                      onChange={(e) => setAutoQueueOnRelease(e.target.checked)}
                      className="h-4 w-4 accent-[#0F627A]"
                    />
                    Auto-queue parent SMS on official release
                  </label>
                )}
              </div>
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              <Button onClick={handleAssembleAndPrintFullPacket}>
                <FileCheck2 className="h-4 w-4" />
                Assemble Reports &amp; Release Form
              </Button>
              <Button variant="secondary" onClick={handlePrintReleaseFormOnly}>
                <Printer className="h-4 w-4" />
                Print Releasing Form
              </Button>
              <Button variant="secondary" onClick={() => handlePrintReports()}>
                <Printer className="h-4 w-4" />
                Print Class Report Forms
              </Button>
              <Button variant="secondary" onClick={handlePrintClassMerit}>
                <Printer className="h-4 w-4" />
                Print Merit List (Landscape)
              </Button>
              <Button variant="secondary" onClick={() => handlePrintReleaseMeritReport('school')}>
                <FileCheck2 className="h-4 w-4" />
                Release Merit Report
              </Button>
              <Button variant="secondary" onClick={() => handleExportReleaseMeritCsv('school')}>
                <Download className="h-4 w-4" />
                Release Merit CSV
              </Button>
              <Button variant="secondary" onClick={() => handleExportMeritCsv('class')}>
                <Download className="h-4 w-4" />
                Download Class CSV
              </Button>
              {isHoe && (
                <>
                  {cohortKeys.length > 1 && (
                    <Button variant="secondary" onClick={handleAssembleAllSeparateReleaseForms}>
                      <FileCheck2 className="h-4 w-4" />
                      All Release Forms (Separate)
                    </Button>
                  )}
                  <Button variant="secondary" onClick={() => handleOpenReleasePreview('form')}>
                    <Eye className="h-4 w-4" />
                    Preview Release Packet
                  </Button>
                  <Button variant="secondary" onClick={handleCheckMissing}>
                    <CheckCircle2 className="h-4 w-4" />
                    Check Missing Marks
                  </Button>
                  <Button variant="success" onClick={handleReleaseGrade}>
                    Release Official Results &amp; Queue SMS
                  </Button>
                </>
              )}
            </div>

            {classLearners.length > 0 && (
              <div className="mt-4 flex flex-col gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:items-end">
                <div className="flex-1 sm:max-w-xs">
                  <Field label="Individual Learner Report">
                    <select
                      className={selectCls}
                      value={oneAdm || classLearners[0]?.adm || ''}
                      onChange={(e) => setOneAdm(e.target.value)}
                    >
                      {classLearners.map((st) => (
                        <option key={st.adm} value={st.adm}>
                          {st.name} ({st.adm})
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>
                <Button
                  variant="secondary"
                  onClick={() => handlePrintReports(oneAdm || classLearners[0]?.adm)}
                >
                  Print Selected Report
                </Button>
              </div>
            )}
          </Panel>

          {liveClassMerit && liveClassMerit.rows.length > 0 && (
            <Panel
              title={`Class Merit List Broadsheet — ${activeClass}`}
              subtitle={`${systemLabel(liveClassMerit.system)} · ${modeLabel} · ${liveClassMerit.rows.length} learner(s) · ${liveClassMerit.subjects.length} subject(s)${prevExamLabel ? ` · Deviation vs ${prevExamLabel}` : ''}`}
              actions={
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" size="sm" onClick={handlePrintClassMerit}>
                    <Printer className="h-3.5 w-3.5" />
                    Print Broadsheet
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => handleExportMeritCsv('class')}>
                    <Download className="h-3.5 w-3.5" />
                    Excel / CSV
                  </Button>
                  {isHoe && (activeCohortObj?.classNames.length || 0) > 1 && (
                    <Button variant="secondary" size="sm" onClick={() => handleExportMeritCsv('cohort')}>
                      <Download className="h-3.5 w-3.5" />
                      Cohort CSV
                    </Button>
                  )}
                </div>
              }
            >
              <MeritBroadsheetTable
                school={school}
                rows={liveClassMerit.rows}
                subjects={liveClassMerit.subjects}
                system={liveClassMerit.system}
                prevRows={liveClassMerit.prevRows}
                prevExamLabel={prevExamLabel}
                cohortRows={liveClassMerit.cohortRows}
                showClassCol={false}
              />
            </Panel>
          )}

          {missingList.length > 0 && (
            <Panel
              title="Missing Marks Audit"
              subtitle={`${missingList.length} missing subject mark(s) blocking official release`}
            >
              <DataTable
                headers={['Class', 'ADM', 'Learner', 'Subject', 'Assessment']}
                rows={missingList.slice(0, 200).map((m) => [m.cn, m.adm, m.name, m.sub, m.ex])}
              />
            </Panel>
          )}

          <ReleasedDocumentsPanel school={school} session={session} mode="reports-table" />

          <Panel
            title="Parent SMS & WhatsApp Dispatch Centre"
            subtitle={
              smsQueue.length > 0
                ? `${smsQueue.length} message(s) · ~${totalUnits} SMS unit(s) total · ${sentCount}/${smsQueue.length} marked sent`
                : 'Auto-populated on official release, or generate anytime for a class or entire cohort.'
            }
            actions={
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" size="sm" onClick={() => handleBuildSms('class')}>
                  <MessageSquare className="h-4 w-4" />
                  Queue Class SMS
                </Button>
                {isHoe && (
                  <Button variant="secondary" size="sm" onClick={() => handleBuildSms('cohort')}>
                    Queue Full Cohort
                  </Button>
                )}
              </div>
            }
          >
            {/* Template Selector */}
            <div className="mb-4 flex flex-col gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-slate-700">SMS Format:</span>
                {(
                  [
                    ['compact', 'Compact (1–2 units)'],
                    ['standard', 'Standard (Ranks + Dev)'],
                    ['full', 'Full (Fees + Attendance)'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setSmsTemplate(key);
                      if (smsQueue.length > 0) {
                        handleBuildSms('class', key);
                      }
                    }}
                    className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                      smsTemplate === key
                        ? 'border-[#0F627A] bg-[#0F627A] text-white'
                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {smsQueue.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="secondary" size="sm" onClick={handleCopyAllMessages}>
                    <Copy className="h-3.5 w-3.5" />
                    Copy All
                  </Button>
                  <Button size="sm" onClick={handleExportBulkSmsCsv}>
                    <Download className="h-3.5 w-3.5" />
                    Bulk SMS CSV
                  </Button>
                </div>
              )}
            </div>

            {missingPhoneList.length > 0 && (
              <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                <p className="flex items-center gap-1.5 font-semibold">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  {missingPhoneList.length} learner(s) skipped because no parent phone number is saved:
                </p>
                <p className="mt-1 text-amber-800">
                  {missingPhoneList
                    .slice(0, 12)
                    .map((x) => `${x.name} (${x.adm})`)
                    .join(', ')}
                  {missingPhoneList.length > 12 ? ` and ${missingPhoneList.length - 12} more` : ''}
                </p>
              </div>
            )}

            {smsQueue.length === 0 ? (
              <p className="text-xs text-slate-500">
                Release official results or click &ldquo;Queue Class SMS&rdquo; to generate personalized
                messages ready for SMS, WhatsApp, or Bulk SMS upload (Africa&rsquo;s Talking, AdvantaSMS, TextSMS).
              </p>
            ) : (
              <div className="space-y-3">
                {smsQueue.map((item) => {
                  const waPhone = normalizeKenyaPhone(item.phone);
                  return (
                    <div
                      key={item.key}
                      className={`rounded-lg border p-4 transition-colors ${
                        item.sent ? 'border-emerald-200 bg-emerald-50/40' : 'border-slate-200 bg-white'
                      }`}
                    >
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                          <p className="text-sm font-semibold text-[#0F1F33]">
                            {item.name}{' '}
                            <span className="font-mono text-xs font-normal text-slate-500">
                              · {item.adm} · {item.className} · {item.phone}
                            </span>
                          </p>
                          <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                            {item.chars} chars · {item.units} SMS unit{item.units === 1 ? '' : 's'}
                            {item.sent ? ' · Marked Sent' : ''}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => markItemSent(item.key, !item.sent)}
                          >
                            <Check className="h-3.5 w-3.5" />
                            {item.sent ? 'Undo Sent' : 'Mark Sent'}
                          </Button>
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => {
                              navigator.clipboard?.writeText(item.message);
                              toast(`Copied message for ${item.name}.`, 'success');
                            }}
                          >
                            <Copy className="h-3.5 w-3.5" />
                            Copy
                          </Button>
                          {waPhone && (
                            <a
                              href={`https://wa.me/${waPhone}?text=${encodeURIComponent(item.message)}`}
                              target="_blank"
                              rel="noreferrer"
                              onClick={() => markItemSent(item.key, true)}
                              className="inline-flex min-h-[34px] items-center justify-center gap-1 rounded-lg bg-[#15803D] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#166534]"
                            >
                              <Send className="h-3 w-3" />
                              WhatsApp
                            </a>
                          )}
                          <a
                            href={`sms:${encodeURIComponent(item.phone.replace(/[^+0-9]/g, ''))}?body=${encodeURIComponent(item.message)}`}
                            onClick={() => markItemSent(item.key, true)}
                            className="inline-flex min-h-[34px] items-center justify-center rounded-lg bg-[#0F627A] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#0B4D61]"
                          >
                            SMS App
                          </a>
                        </div>
                      </div>
                      <pre className="mt-3 max-h-40 overflow-y-auto rounded-md bg-slate-50 p-3 font-sans text-xs leading-relaxed whitespace-pre-wrap text-slate-700">
                        {item.message}
                      </pre>
                    </div>
                  );
                })}
              </div>
            )}
          </Panel>

          {/* HOD / HOE Pre-Release Preview Modal */}
          {releasePreviewOpen && releaseCohortData && (
            <div
              className="no-print fixed inset-0 z-[92] flex items-center justify-center bg-[#0F1F33]/60 p-3 sm:p-6"
              role="dialog"
              aria-modal="true"
            >
              <div className="flex max-h-[92vh] w-full max-w-[1180px] flex-col overflow-hidden rounded-xl border border-slate-200 bg-[#F5F7FA] shadow-xl">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-3.5">
                  <div className="min-w-0">
                    <h2 className="truncate text-base font-bold text-[#0F1F33]">
                      Release Preview — {activeCohortLabel} · {modeLabel}
                    </h2>
                    <p className="text-xs text-slate-500">
                      {systemLabel(releaseCohortData.system)} ·{' '}
                      {releaseCohortData.classNames.length} stream(s) ·{' '}
                      {releaseCohortData.rows.length} learner(s) ·{' '}
                      {releaseCohortData.phonesReady}/{releaseCohortData.rows.length} parent phones
                      {missingList.length > 0
                        ? ` · ${missingList.length} missing mark(s)`
                        : ' · Ready to release'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="flex rounded-lg bg-slate-100 p-0.5 text-xs font-semibold">
                      <button
                        type="button"
                        onClick={() => setPreviewTab('form')}
                        className={`rounded-md px-3 py-1.5 transition-colors whitespace-nowrap ${
                          previewTab === 'form'
                            ? 'bg-white text-[#0F1F33] shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Releasing Form
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewTab('report')}
                        className={`rounded-md px-3 py-1.5 transition-colors whitespace-nowrap ${
                          previewTab === 'report'
                            ? 'bg-white text-[#0F1F33] shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Report Forms ({releaseCohortData.rows.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewTab('merit')}
                        className={`rounded-md px-3 py-1.5 transition-colors whitespace-nowrap ${
                          previewTab === 'merit'
                            ? 'bg-white text-[#0F1F33] shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Merit List
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewTab('releaseMerit')}
                        className={`rounded-md px-3 py-1.5 transition-colors whitespace-nowrap ${
                          previewTab === 'releaseMerit'
                            ? 'bg-white text-[#0F1F33] shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Release Merit Report
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setReleasePreviewOpen(false)}
                      className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100"
                      aria-label="Close release preview"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {missingList.length > 0 && (
                  <div className="flex items-center gap-2 border-b border-amber-200 bg-amber-50 px-5 py-2 text-xs font-medium text-amber-900">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    {missingList.length} missing subject mark(s) found. Complete all marks before confirming official release.
                  </div>
                )}

                <div className="flex-1 overflow-y-auto p-4 sm:p-6">
                  {previewTab === 'form' ? (
                    <ReleaseFormDocument
                      school={school}
                      gradeLabel={activeCohort}
                      classNames={releaseCohortData.classNames}
                      system={releaseCohortData.system}
                      modeLabel={modeLabel}
                      examNames={chosenExams}
                      rows={releaseCohortData.rows}
                      subjects={releaseCohortData.subjects}
                      prevRows={releaseCohortData.prevRows}
                      prevExamLabel={prevExamLabel}
                      missingCount={missingList.length}
                      released={school.gradeReleases.some(
                        (r) =>
                          r.grade === activeCohort &&
                          r.system === releaseCohortData.system &&
                          r.mode === mode &&
                          (mode === 'combined' ? r.term === term : r.exam === exam),
                      )}
                      releasedAt={new Date().toISOString()}
                      releasedByName={session.name}
                      releasedByRole={session.role}
                      closingDate={closingDate}
                      openingDate={openingDate}
                      compactBreakAfter={false}
                    />
                  ) : previewTab === 'report' ? (
                    <div className="space-y-4">
                      {releaseCohortData.rows.length > 0 ? (
                        <>
                          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-2.5">
                            <span className="text-xs font-semibold text-slate-700">
                              Previewing how released assessment report forms will look:
                            </span>
                            <select
                              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-[#0F1F33]"
                              value={previewAdm || releaseCohortData.rows[0].student.adm}
                              onChange={(e) => setPreviewAdm(e.target.value)}
                            >
                              {releaseCohortData.rows.map((r) => (
                                <option key={`${r.className}-${r.student.adm}`} value={r.student.adm}>
                                  {r.student.name} ({r.student.adm}) — {r.className}
                                </option>
                              ))}
                            </select>
                          </div>
                          {(() => {
                            const sampleRow =
                              releaseCohortData.rows.find((r) => r.student.adm === previewAdm) ||
                              releaseCohortData.rows[0];
                            const prevRow = releaseCohortData.prevRows?.find(
                              (pr) => pr.student.adm === sampleRow.student.adm,
                            );
                            const prevSubjectMap: Record<string, number | null> = {};
                            prevRow?.subjectMarks.forEach((m) => {
                              prevSubjectMap[m.sub] = m.pct;
                            });
                            return (
                              <LearnerReportDocument
                                school={school}
                                row={sampleRow}
                                classTotal={releaseCohortData.validCount || releaseCohortData.rows.length}
                                cohortPos={sampleRow.position}
                                cohortTotal={releaseCohortData.validCount || releaseCohortData.rows.length}
                                classMean={releaseCohortData.cohortMean}
                                subjectBenchmarks={releaseCohortData.benchmarks}
                                prevSubjectMap={prevSubjectMap}
                                prevOverall={prevRow?.overall ?? null}
                                modeLabel={modeLabel}
                                examNames={chosenExams}
                                showFees={showFeesOnReport}
                                closingDate={closingDate}
                                openingDate={openingDate}
                              />
                            );
                          })()}
                        </>
                      ) : (
                        <p className="py-10 text-center text-sm text-slate-500">
                          No learners registered in this cohort yet.
                        </p>
                      )}
                    </div>
                  ) : previewTab === 'releaseMerit' ? (
                    <ReleaseMeritReportDocument
                      school={school}
                      classNames={classNames}
                      examNames={chosenExams}
                      modeLabel={modeLabel}
                      termLabel={mode === 'combined' ? term : school.profile.term}
                      preparedByName={session.name}
                      preparedByRole={session.role}
                      released={school.gradeReleases.some(
                        (r) =>
                          r.mode === mode &&
                          (mode === 'combined' ? r.term === term : r.exam === exam),
                      )}
                    />
                  ) : (
                    <MeritListDocument
                      school={school}
                      title={`Official ${systemLabel(releaseCohortData.system)} Merit List (Preview)`}
                      subtitle={`${activeCohortLabel} · ${modeLabel}${prevExamLabel ? ` · Deviation vs ${prevExamLabel}` : ''}`}
                      rows={releaseCohortData.rows}
                      subjects={releaseCohortData.subjects}
                      system={releaseCohortData.system}
                      prevRows={releaseCohortData.prevRows}
                      prevExamLabel={prevExamLabel}
                    />
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-white px-5 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => handleExportMeritCsv('cohort')}
                    >
                      <Download className="h-3.5 w-3.5" />
                      Cohort CSV
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setReleasePreviewOpen(false);
                        handleAssembleAndPrintFullPacket();
                      }}
                    >
                      <Printer className="h-3.5 w-3.5" />
                      Print Full Packet
                    </Button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="secondary"
                      onClick={() => setReleasePreviewOpen(false)}
                    >
                      Close Preview
                    </Button>
                    <Button
                      variant="success"
                      disabled={missingList.length > 0 || releaseCohortData.rows.length === 0}
                      onClick={handleReleaseGrade}
                    >
                      Confirm &amp; Release Official Results
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

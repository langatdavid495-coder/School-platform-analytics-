import React, { useMemo, useState } from 'react';
import { Download, Lock, Unlock } from 'lucide-react';
import { computeGrade, computePct, downloadCsv } from '../../lib/grading';
import {
  appendAudit,
  canEditMarks,
  canManageSchool,
  getAccessibleClasses,
  uid,
} from '../../lib/storage';
import { ExamCycle, SchoolData, SessionIdentity, TERMS } from '../../types/kirwa';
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
import { MarksheetImportPanel } from '../MarksheetImportPanel';

export function ExamsModule({
  school,
  session,
  onUpdate,
}: {
  school: SchoolData;
  session: SessionIdentity;
  onUpdate: (next: SchoolData) => void;
}) {
  const { toast } = useUI();
  const [name, setName] = useState('');
  const [term, setTerm] = useState<string>(school.profile.term || TERMS[0]);
  const [type, setType] = useState<ExamCycle['type']>('Regular');

  function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const clean = name.trim();
    if (!clean) {
      toast('Enter an examination name.', 'error');
      return;
    }
    if (school.exams.some((ex) => ex.name.toLowerCase() === clean.toLowerCase())) {
      toast('An assessment with this name already exists.', 'error');
      return;
    }
    const next: SchoolData = {
      ...school,
      exams: [
        ...school.exams,
        { id: uid('ex'), name: clean, term, type, date: new Date().toLocaleDateString() },
      ],
    };
    onUpdate(appendAudit(next, session, 'Created assessment cycle', clean));
    setName('');
    toast(`Created assessment "${clean}".`, 'success');
  }

  function toggleLock() {
    const next = { ...school, locked: !school.locked };
    onUpdate(appendAudit(next, session, next.locked ? 'Locked marks entry' : 'Unlocked marks entry'));
    toast(next.locked ? 'Marks entry locked.' : 'Marks entry unlocked.', 'info');
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Assessment Cycles"
        description="Deploy examinations and control whether teachers can enter or edit marks."
        actions={
          canManageSchool(session.role) ? (
            <Button variant={school.locked ? 'success' : 'danger'} onClick={toggleLock}>
              {school.locked ? <Unlock className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
              {school.locked ? 'Unlock Marks Entry' : 'Lock Marks Entry'}
            </Button>
          ) : undefined
        }
      />

      {canManageSchool(session.role) && (
        <Panel title="Create Assessment Window">
          <form onSubmit={handleCreate} className="grid grid-cols-1 gap-3 sm:grid-cols-4 sm:items-end">
            <Field label="Exam Name">
              <input
                className={inputCls}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Mid-Term Examination"
                required
              />
            </Field>
            <Field label="Term">
              <select className={selectCls} value={term} onChange={(e) => setTerm(e.target.value)}>
                {TERMS.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </Field>
            <Field label="Exam Type">
              <select
                className={selectCls}
                value={type}
                onChange={(e) => setType(e.target.value as ExamCycle['type'])}
              >
                <option>Regular</option>
                <option>End-Term Combined</option>
                <option>Speed Test</option>
                <option>SPA</option>
              </select>
            </Field>
            <Button type="submit" className="w-full">
              Create Assessment
            </Button>
          </form>
        </Panel>
      )}

      <Panel title="Registered Assessments" subtitle={`${school.exams.length} cycle(s)`}>
        <DataTable
          headers={['Assessment', 'Term', 'Type', 'Created', 'Status']}
          rows={school.exams.map((ex) => [
            <span key={ex.id} className="font-medium">{ex.name}</span>,
            ex.term,
            ex.type,
            ex.date,
            ex.released ? 'Released' : 'Open',
          ])}
          emptyText="No assessment cycles created yet."
        />
      </Panel>
    </div>
  );
}

export function ResultsModule({
  school,
  session,
  onUpdate,
}: {
  school: SchoolData;
  session: SessionIdentity;
  onUpdate: (next: SchoolData) => void;
}) {
  const { toast } = useUI();

  if (session.role === 'LEARNER' || session.role === 'PARENT') {
    const adm = session.role === 'LEARNER' ? session.learnerAdm : session.childAdm;
    const rows: Array<[string, string, string, string, string]> = [];
    Object.values(school.classes).forEach((cls) => {
      const st = cls.students[adm || ''];
      if (!st) return;
      Object.entries(st.marks || {}).forEach(([ex, subs]) => {
        Object.entries(subs).forEach(([sub, m]) => {
          rows.push([ex, sub, `${m.raw}/${m.outOf}`, `${m.pct}%`, m.grade]);
        });
      });
    });

    return (
      <div className="space-y-6">
        <PageHeader title="My Results" description="Saved assessment scores and grades." />
        <Panel>
          <DataTable
            headers={['Assessment', 'Subject', 'Mark', 'Percentage', 'Grade / Level']}
            numericCols={[2, 3]}
            rows={rows}
            emptyText="No results have been recorded yet."
          />
        </Panel>
      </div>
    );
  }

  const classes = useMemo(() => getAccessibleClasses(school, session), [school, session]);
  const [selectedClass, setSelectedClass] = useState(classes[0] || '');
  const activeClass = school.classes[selectedClass] ? selectedClass : classes[0] || '';
  const subjects = school.classes[activeClass]?.subjects || [];
  const [selectedSubject, setSelectedSubject] = useState(subjects[0] || '');
  const activeSubject = subjects.includes(selectedSubject) ? selectedSubject : subjects[0] || '';
  const [selectedExam, setSelectedExam] = useState(school.exams[0]?.name || '');
  const [outOf, setOutOf] = useState(100);
  const [draftMarks, setDraftMarks] = useState<Record<string, string>>({});
  const [loadedKey, setLoadedKey] = useState('');

  const ledgerKey = `${activeClass}|${activeSubject}|${selectedExam}`;
  const clsObj = school.classes[activeClass];
  const learners = clsObj ? Object.values(clsObj.students) : [];

  function loadLedger() {
    if (!activeClass || !activeSubject || !selectedExam.trim()) {
      toast('Select a class, subject, and assessment.', 'error');
      return;
    }
    if (!canEditMarks(session, activeClass, activeSubject)) {
      toast('You are not assigned to enter marks for this class and subject.', 'error');
      return;
    }
    const nextDraft: Record<string, string> = {};
    learners.forEach((st) => {
      const m = st.marks?.[selectedExam]?.[activeSubject];
      nextDraft[st.adm] = m ? String(m.raw) : '';
    });
    setDraftMarks(nextDraft);
    setLoadedKey(ledgerKey);
  }

  function handleSave() {
    if (school.locked) {
      toast('Marks entry is currently locked by the Head of Examination.', 'error');
      return;
    }
    if (!clsObj || !activeSubject || !selectedExam.trim()) return;
    if (!Number.isFinite(outOf) || outOf <= 0) {
      toast('Maximum marks must be greater than zero.', 'error');
      return;
    }

    for (const [adm, rawStr] of Object.entries(draftMarks)) {
      if (rawStr === '') continue;
      const num = Number(rawStr);
      if (!Number.isFinite(num) || num < 0 || num > outOf) {
        toast(`Mark for ADM ${adm} must be between 0 and ${outOf}.`, 'error');
        return;
      }
    }

    const updatedStudents = { ...clsObj.students };
    learners.forEach((st) => {
      const rawStr = draftMarks[st.adm] ?? '';
      const stuMarks = { ...(st.marks || {}) };
      const examMarks = { ...(stuMarks[selectedExam] || {}) };
      if (rawStr === '') {
        delete examMarks[activeSubject];
      } else {
        const raw = Number(rawStr);
        const pct = computePct(raw, outOf);
        examMarks[activeSubject] = {
          raw,
          outOf,
          pct,
          grade: computeGrade(pct, clsObj.system, school.gradingScale),
          updatedAt: new Date().toISOString(),
        };
      }
      stuMarks[selectedExam] = examMarks;
      updatedStudents[st.adm] = { ...st, marks: stuMarks };
    });

    const exams = school.exams.some((e) => e.name === selectedExam)
      ? school.exams
      : [
          ...school.exams,
          {
            id: uid('ex'),
            name: selectedExam,
            term: school.profile.term || 'Term 1',
            type: 'Regular' as const,
            date: new Date().toLocaleDateString(),
          },
        ];

    const next: SchoolData = {
      ...school,
      exams,
      classes: {
        ...school.classes,
        [activeClass]: { ...clsObj, students: updatedStudents },
      },
    };
    onUpdate(appendAudit(next, session, 'Saved marks', `${activeClass} · ${activeSubject} · ${selectedExam}`));
    toast('Marks saved and grades recalculated.', 'success');
  }

  function exportAllMarks() {
    const rows: Array<Array<string | number>> = [
      ['Class', 'ADM', 'Learner', 'Assessment', 'Subject', 'Mark', 'Out Of', 'Percent', 'Grade'],
    ];
    Object.entries(school.classes).forEach(([cn, c]) => {
      Object.values(c.students).forEach((st) => {
        Object.entries(st.marks || {}).forEach(([ex, subs]) => {
          Object.entries(subs).forEach(([sub, m]) => {
            rows.push([cn, st.adm, st.name, ex, sub, m.raw, m.outOf, m.pct, m.grade]);
          });
        });
      });
    });
    downloadCsv(`${school.code}_Kirwa_Marks.csv`, rows);
    toast('Marks CSV exported.', 'success');
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Results & Marks Entry"
        description="Load a class mark sheet, enter scores, and export CSV records."
        actions={
          <Button variant="secondary" onClick={exportAllMarks}>
            <Download className="h-4 w-4" />
            Export Marks CSV
          </Button>
        }
      />

      {classes.length === 0 ? (
        <EmptyState
          title="No classes available"
          description="Register classes and learners before entering marks."
        />
      ) : (
        <>
          <Panel title="Mark Sheet Setup">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5 lg:items-end">
              <Field label="Class / Stream">
                <select
                  className={selectCls}
                  value={activeClass}
                  onChange={(e) => {
                    setSelectedClass(e.target.value);
                    setLoadedKey('');
                  }}
                >
                  {classes.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </Field>
              <Field label="Subject">
                <select
                  className={selectCls}
                  value={activeSubject}
                  onChange={(e) => {
                    setSelectedSubject(e.target.value);
                    setLoadedKey('');
                  }}
                >
                  {subjects.map((sub) => (
                    <option key={sub}>{sub}</option>
                  ))}
                </select>
              </Field>
              <Field label="Assessment Name">
                <input
                  className={inputCls}
                  list="kirwa-exam-list"
                  value={selectedExam}
                  onChange={(e) => {
                    setSelectedExam(e.target.value);
                    setLoadedKey('');
                  }}
                  placeholder="e.g. End Term 1"
                />
                <datalist id="kirwa-exam-list">
                  {school.exams.map((e) => (
                    <option key={e.id} value={e.name} />
                  ))}
                </datalist>
              </Field>
              <Field label="Out Of">
                <input
                  className={`${inputCls} font-mono`}
                  type="number"
                  min={1}
                  value={outOf}
                  onChange={(e) => setOutOf(Number(e.target.value))}
                />
              </Field>
              <Button onClick={loadLedger} className="w-full">
                Load Ledger
              </Button>
            </div>
          </Panel>

          {loadedKey === ledgerKey && clsObj && (
            <Panel
              title={`${activeClass} — ${activeSubject} (${selectedExam})`}
              subtitle={`Out of ${outOf} · ${learners.length} learner(s)`}
              actions={
                <Button variant="success" onClick={handleSave} disabled={school.locked}>
                  Save Marks
                </Button>
              }
            >
              <DataTable
                headers={['ADM', 'Learner Name', `Mark (0–${outOf})`, 'Percent', 'Grade / Level']}
                numericCols={[3]}
                rows={learners.map((st) => {
                  const val = draftMarks[st.adm] ?? '';
                  const num = val === '' ? null : Number(val);
                  const pct = num !== null && Number.isFinite(num) ? computePct(num, outOf) : null;
                  return [
                    <span key={st.adm} className="font-mono text-xs tabular-nums">
                      {st.adm}
                    </span>,
                    st.name,
                    <input
                      key={`${st.adm}-in`}
                      type="number"
                      min={0}
                      max={outOf}
                      step="any"
                      value={val}
                      disabled={school.locked}
                      onChange={(e) =>
                        setDraftMarks((prev) => ({ ...prev, [st.adm]: e.target.value }))
                      }
                      className="w-28 rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-sm tabular-nums"
                    />,
                    pct === null ? '—' : `${pct}%`,
                    pct === null ? '—' : computeGrade(pct, clsObj.system, school.gradingScale),
                  ];
                })}
                emptyText="No learners registered in this class."
              />
            </Panel>
          )}

          {activeClass && clsObj && (
            <MarksheetImportPanel
              school={school}
              session={session}
              activeClass={activeClass}
              selectedExam={selectedExam || school.exams[0]?.name || 'End Term'}
              outOf={outOf}
              onUpdate={onUpdate}
            />
          )}
        </>
      )}
    </div>
  );
}

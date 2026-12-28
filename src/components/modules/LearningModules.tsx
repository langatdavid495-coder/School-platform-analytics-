import React, { useMemo, useState } from 'react';
import { Download, Printer, Trash2 } from 'lucide-react';
import { appendAudit, getAccessibleClasses, getAccessibleStudents, uid } from '../../lib/storage';
import {
  OnlineExam,
  OnlineQuestion,
  SchemeEntry,
  SchoolData,
  SessionIdentity,
  TERMS,
} from '../../types/kirwa';
import { SchemePrintDocument } from '../PrintDocuments';
import {
  Button,
  DataTable,
  Field,
  PageHeader,
  Panel,
  inputCls,
  selectCls,
  textareaCls,
  useUI,
} from '../UI';

export function OnlineExamsModule({
  school,
  session,
  onUpdate,
}: {
  school: SchoolData;
  session: SessionIdentity;
  onUpdate: (next: SchoolData) => void;
}) {
  const { toast, confirm } = useUI();
  const canCreate = ['HOE', 'HOS', 'PRINCIPAL', 'DEPUTY', 'HOD', 'TR'].includes(session.role);
  const classes = getAccessibleClasses(school, session);

  const [title, setTitle] = useState('');
  const [cls, setCls] = useState(classes[0] || '');
  const [rawQuestions, setRawQuestions] = useState('');

  const [activeExam, setActiveExam] = useState<OnlineExam | null>(null);
  const [learnerAdm, setLearnerAdm] = useState(session.learnerAdm || '');
  const [answers, setAnswers] = useState<Record<number, string>>({});

  function handlePublish(e: React.FormEvent) {
    e.preventDefault();
    const lines = rawQuestions
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (!title.trim() || !cls || lines.length === 0) {
      toast('Enter title, class, and at least one question.', 'error');
      return;
    }
    const questions: OnlineQuestion[] = [];
    for (const line of lines) {
      const parts = line.split('|').map((x) => x.trim());
      if (parts.length !== 6 || !['A', 'B', 'C', 'D'].includes(parts[5].toUpperCase())) {
        toast('Format each line as: Question | A | B | C | D | CorrectLetter', 'error');
        return;
      }
      questions.push({
        q: parts[0],
        opts: [parts[1], parts[2], parts[3], parts[4]],
        ans: parts[5].toUpperCase() as 'A' | 'B' | 'C' | 'D',
      });
    }
    const next: SchoolData = {
      ...school,
      onlineExams: [
        ...school.onlineExams,
        {
          id: uid('ox'),
          title: title.trim(),
          className: cls,
          questions,
          attempts: [],
          date: new Date().toLocaleDateString(),
        },
      ],
    };
    onUpdate(appendAudit(next, session, 'Published online exam', title.trim()));
    setTitle('');
    setRawQuestions('');
    toast('Online exam published.', 'success');
  }

  function startAttempt(exam: OnlineExam) {
    setActiveExam(exam);
    setLearnerAdm(session.learnerAdm || '');
    setAnswers({});
  }

  function submitAttempt(e: React.FormEvent) {
    e.preventDefault();
    if (!activeExam) return;
    const adm = (session.role === 'LEARNER' ? session.learnerAdm : learnerAdm)?.trim();
    if (!adm) {
      toast('Enter learner admission number.', 'error');
      return;
    }
    const st = school.classes[activeExam.className]?.students[adm];
    if (!st) {
      toast(`ADM ${adm} not found in ${activeExam.className}.`, 'error');
      return;
    }
    if (activeExam.attempts.some((a) => a.adm === adm)) {
      toast('This learner has already submitted this exam.', 'error');
      return;
    }
    let score = 0;
    const details = activeExam.questions.map((q, idx) => {
      const picked = answers[idx] || '';
      const correct = picked === q.ans;
      if (correct) score += 1;
      return { question: idx, picked, correct };
    });
    const next: SchoolData = {
      ...school,
      onlineExams: school.onlineExams.map((ex) =>
        ex.id === activeExam.id
          ? {
              ...ex,
              attempts: [
                ...ex.attempts,
                {
                  id: uid('attm'),
                  adm,
                  name: st.name,
                  score,
                  total: ex.questions.length,
                  answers: details,
                  date: new Date().toLocaleString(),
                },
              ],
            }
          : ex,
      ),
    };
    onUpdate(appendAudit(next, session, 'Submitted online exam', `${activeExam.title} · ${adm}`));
    toast(`Submitted! Score: ${score}/${activeExam.questions.length}`, 'success');
    setActiveExam(null);
  }

  async function toggleCancelAttempt(examId: string, attemptId: string) {
    const exam = school.onlineExams.find((x) => x.id === examId);
    const att = exam?.attempts.find((a) => a.id === attemptId);
    if (!exam || !att) return;
    if (!att.cancelled) {
      const ok = await confirm({
        title: 'Cancel attempt?',
        description: `Sets score for ${att.name} to 0 (grade Y). You can restore it later.`,
        confirmLabel: 'Cancel Attempt',
        danger: true,
      });
      if (!ok) return;
    }
    const next: SchoolData = {
      ...school,
      onlineExams: school.onlineExams.map((ex) =>
        ex.id === examId
          ? {
              ...ex,
              attempts: ex.attempts.map((a) =>
                a.id === attemptId
                  ? a.cancelled
                    ? { ...a, cancelled: false, score: a.originalScore ?? a.score, grade: '' }
                    : { ...a, cancelled: true, originalScore: a.score, score: 0, grade: 'Y' }
                  : a,
              ),
            }
          : ex,
      ),
    };
    onUpdate(next);
    toast(att.cancelled ? 'Attempt restored.' : 'Attempt cancelled.', 'info');
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Online Exams" description="Publish multiple-choice assessments with automatic single-attempt grading." />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {canCreate && (
          <Panel title="Create Quiz">
            <form onSubmit={handlePublish} className="space-y-3.5">
              <Field label="Exam Title">
                <input className={inputCls} value={title} onChange={(e) => setTitle(e.target.value)} required />
              </Field>
              <Field label="Class">
                <select className={selectCls} value={cls} onChange={(e) => setCls(e.target.value)} required>
                  {classes.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </Field>
              <Field
                label="Questions (one per line)"
                hint="Format: Question | Option A | Option B | Option C | Option D | A/B/C/D"
              >
                <textarea
                  className={`${textareaCls} font-mono text-xs`}
                  rows={6}
                  value={rawQuestions}
                  onChange={(e) => setRawQuestions(e.target.value)}
                  placeholder="2 + 2 = ? | 3 | 4 | 5 | 6 | B"
                  required
                />
              </Field>
              <Button type="submit">Publish Exam</Button>
            </form>
          </Panel>
        )}

        <Panel title="Published Exams" className={canCreate ? '' : 'lg:col-span-2'}>
          {school.onlineExams.length === 0 ? (
            <p className="text-xs text-slate-500">No online exams published yet.</p>
          ) : (
            <div className="space-y-3">
              {school.onlineExams.map((ex) => (
                <div key={ex.id} className="rounded-lg border border-slate-200 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-[#0F1F33]">{ex.title}</p>
                      <p className="text-xs text-slate-500">
                        {ex.className} · {ex.questions.length} question(s) · {ex.attempts.length} attempt(s)
                      </p>
                    </div>
                    <Button size="sm" onClick={() => startAttempt(ex)}>
                      Take Exam
                    </Button>
                  </div>
                  {ex.attempts.length > 0 && canCreate && (
                    <ul className="mt-3 divide-y divide-slate-100 border-t border-slate-100 pt-2 text-xs">
                      {ex.attempts.map((a) => (
                        <li key={a.id} className="flex items-center justify-between py-1.5">
                          <span>
                            {a.name} ({a.adm}):{' '}
                            <strong className="font-mono tabular-nums">
                              {a.score}/{a.total}
                            </strong>
                            {a.cancelled ? ' · Cancelled (Y)' : ''}
                          </span>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => toggleCancelAttempt(ex.id, a.id)}
                          >
                            {a.cancelled ? 'Restore' : 'Cancel'}
                          </Button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>

      {activeExam && (
        <Panel
          title={`${activeExam.title} — Learner Attempt`}
          subtitle={activeExam.className}
          actions={
            <Button variant="secondary" size="sm" onClick={() => setActiveExam(null)}>
              Close
            </Button>
          }
        >
          <form onSubmit={submitAttempt} className="space-y-4">
            {session.role !== 'LEARNER' && (
              <div className="max-w-xs">
                <Field label="Learner Admission Number">
                  <input
                    className={`${inputCls} font-mono`}
                    value={learnerAdm}
                    onChange={(e) => setLearnerAdm(e.target.value)}
                    required
                  />
                </Field>
              </div>
            )}
            {activeExam.questions.map((q, idx) => (
              <div key={idx} className="rounded-lg border border-slate-200 p-4">
                <p className="mb-2 text-sm font-medium text-[#0F1F33]">
                  {idx + 1}. {q.q}
                </p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {q.opts.map((opt, oi) => {
                    const letter = 'ABCD'[oi];
                    return (
                      <label
                        key={letter}
                        className="flex cursor-pointer items-center gap-2 rounded-md border border-slate-200 px-3 py-2 text-sm hover:bg-slate-50"
                      >
                        <input
                          type="radio"
                          name={`q_${idx}`}
                          value={letter}
                          checked={answers[idx] === letter}
                          onChange={() => setAnswers((prev) => ({ ...prev, [idx]: letter }))}
                        />
                        <span>
                          <strong>{letter}.</strong> {opt}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            ))}
            <Button type="submit" variant="success">
              Submit One Attempt
            </Button>
          </form>
        </Panel>
      )}
    </div>
  );
}

export function HomeworkModule({
  school,
  session,
  onUpdate,
}: {
  school: SchoolData;
  session: SessionIdentity;
  onUpdate: (next: SchoolData) => void;
}) {
  const { toast } = useUI();
  const canAssign = !['LEARNER', 'PARENT'].includes(session.role);
  const classes = getAccessibleClasses(school, session);

  const [title, setTitle] = useState('');
  const [cls, setCls] = useState(classes[0] || '');
  const [due, setDue] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [feedback, setFeedback] = useState<Record<string, { mark: string; comment: string }>>({});

  function readDataUrl(f: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => reject(new Error('Read error'));
      r.readAsDataURL(f);
    });
  }

  async function publishHomework(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || !file) {
      toast('Enter a title and choose a PDF file.', 'error');
      return;
    }
    if (file.size > 1500000) {
      toast('Keep homework PDF files under 1.5 MB for reliable storage.', 'error');
      return;
    }
    const dataUrl = await readDataUrl(file);
    const next: SchoolData = {
      ...school,
      homework: [
        ...school.homework,
        {
          id: uid('hw'),
          title: title.trim(),
          className: cls,
          due,
          fileName: file.name,
          dataUrl,
          submissions: [],
          createdAt: new Date().toISOString(),
        },
      ],
    };
    onUpdate(appendAudit(next, session, 'Published homework', title.trim()));
    setTitle('');
    setDue('');
    setFile(null);
    if (dataUrl.length > 220000) {
      toast('Homework saved locally (files over ~160 KB sync metadata only to Firebase).', 'info');
    } else {
      toast('Homework PDF published and synced.', 'success');
    }
  }

  async function submitAnswer(hwId: string, f: File | null, admInput: string) {
    if (!f) {
      toast('Choose an answer file first.', 'error');
      return;
    }
    if (f.size > 1000000) {
      toast('Keep submissions under 1 MB for browser storage.', 'error');
      return;
    }
    const adm = (session.role === 'LEARNER' ? session.learnerAdm : admInput)?.trim();
    const st = getAccessibleStudents(school, session).find((s) => s.adm === adm);
    if (!st) {
      toast('Enter a valid learner admission number.', 'error');
      return;
    }
    const dataUrl = await readDataUrl(f);
    const next: SchoolData = {
      ...school,
      homework: school.homework.map((h) =>
        h.id === hwId
          ? {
              ...h,
              submissions: [
                ...h.submissions,
                {
                  id: uid('sub'),
                  adm: st.adm,
                  name: st.name,
                  fileName: f.name,
                  dataUrl,
                  date: new Date().toLocaleString(),
                },
              ],
            }
          : h,
      ),
    };
    onUpdate(appendAudit(next, session, 'Submitted homework', `${hwId} · ${st.adm}`));
    toast('Answer submitted.', 'success');
  }

  function saveFeedback(hwId: string, subId: string) {
    const fb = feedback[subId];
    if (!fb) return;
    const next: SchoolData = {
      ...school,
      homework: school.homework.map((h) =>
        h.id === hwId
          ? {
              ...h,
              submissions: h.submissions.map((s) =>
                s.id === subId ? { ...s, mark: fb.mark, comment: fb.comment } : s,
              ),
            }
          : h,
      ),
    };
    onUpdate(next);
    toast('Feedback saved.', 'success');
  }

  function downloadFile(dataUrl: string, fileName: string) {
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = fileName;
    a.click();
  }

  return (
    <div className="space-y-6">
      <PageHeader title="PDF Homework" description="Assign homework PDFs, collect learner answers, and record teacher feedback." />

      {canAssign && (
        <Panel title="Assign Homework PDF">
          <form onSubmit={publishHomework} className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 lg:items-end">
            <Field label="Title">
              <input className={inputCls} value={title} onChange={(e) => setTitle(e.target.value)} required />
            </Field>
            <Field label="Class">
              <select className={selectCls} value={cls} onChange={(e) => setCls(e.target.value)}>
                {classes.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </Field>
            <Field label="Due Date">
              <input className={inputCls} type="date" value={due} onChange={(e) => setDue(e.target.value)} />
            </Field>
            <Field label="PDF File (max 1.5 MB)">
              <input
                type="file"
                accept="application/pdf"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
                className="text-xs"
              />
            </Field>
            <div className="sm:col-span-2 lg:col-span-4">
              <Button type="submit">Publish Homework</Button>
            </div>
          </form>
        </Panel>
      )}

      <div className="space-y-4">
        {school.homework.length === 0 ? (
          <Panel>
            <p className="text-xs text-slate-500">No homework assignments published yet.</p>
          </Panel>
        ) : (
          school.homework.map((h) => (
            <Panel
              key={h.id}
              title={h.title}
              subtitle={`${h.className} · Due: ${h.due || 'Not set'} · ${h.submissions.length} submission(s)`}
              actions={
                <Button variant="secondary" size="sm" onClick={() => downloadFile(h.dataUrl, h.fileName)}>
                  <Download className="h-3.5 w-3.5" />
                  Download PDF
                </Button>
              }
            >
              <HomeworkSubmitRow
                isLearner={session.role === 'LEARNER'}
                onSubmit={(f, adm) => submitAnswer(h.id, f, adm)}
              />
              {canAssign && h.submissions.length > 0 && (
                <div className="mt-4 space-y-2 border-t border-slate-100 pt-3">
                  {h.submissions.map((sub) => (
                    <div
                      key={sub.id}
                      className="flex flex-col gap-2 rounded-lg border border-slate-200 p-3 sm:flex-row sm:items-center"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold text-[#0F1F33]">
                          {sub.name} ({sub.adm}) — {sub.fileName}
                        </p>
                        <button
                          type="button"
                          onClick={() => downloadFile(sub.dataUrl, sub.fileName)}
                          className="text-xs text-[#0F627A] underline"
                        >
                          Download answer
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          className="w-20 rounded border border-slate-300 px-2 py-1 text-xs"
                          placeholder="Mark"
                          defaultValue={sub.mark || ''}
                          onChange={(e) =>
                            setFeedback((prev) => ({
                              ...prev,
                              [sub.id]: { mark: e.target.value, comment: prev[sub.id]?.comment ?? sub.comment ?? '' },
                            }))
                          }
                        />
                        <input
                          className="w-40 rounded border border-slate-300 px-2 py-1 text-xs"
                          placeholder="Comment"
                          defaultValue={sub.comment || ''}
                          onChange={(e) =>
                            setFeedback((prev) => ({
                              ...prev,
                              [sub.id]: { mark: prev[sub.id]?.mark ?? sub.mark ?? '', comment: e.target.value },
                            }))
                          }
                        />
                        <Button size="sm" variant="secondary" onClick={() => saveFeedback(h.id, sub.id)}>
                          Save
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Panel>
          ))
        )}
      </div>
    </div>
  );
}

function HomeworkSubmitRow({
  isLearner,
  onSubmit,
}: {
  isLearner: boolean;
  onSubmit: (file: File | null, adm: string) => void;
}) {
  const [adm, setAdm] = useState('');
  const [file, setFile] = useState<File | null>(null);
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
      {!isLearner && (
        <input
          className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs sm:w-36"
          placeholder="Learner ADM"
          value={adm}
          onChange={(e) => setAdm(e.target.value)}
        />
      )}
      <input
        type="file"
        accept="application/pdf,image/*"
        onChange={(e) => setFile(e.target.files?.[0] || null)}
        className="text-xs text-slate-600"
      />
      <Button size="sm" variant="success" onClick={() => onSubmit(file, adm)}>
        Submit Answer
      </Button>
    </div>
  );
}

export function SchemeOfWorkModule({
  school,
  session,
  onUpdate,
}: {
  school: SchoolData;
  session: SessionIdentity;
  onUpdate: (next: SchoolData) => void;
}) {
  const { toast, openPrint } = useUI();
  const classes = getAccessibleClasses(school, session);
  const [cls, setCls] = useState(classes[0] || '');
  const activeClass = school.classes[cls] ? cls : classes[0] || '';
  const subjects = school.classes[activeClass]?.subjects || [];
  const [subject, setSubject] = useState(subjects[0] || '');
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [term, setTerm] = useState<string>(TERMS[0]);
  const [week, setWeek] = useState('');
  const [lessons, setLessons] = useState('');
  const [topic, setTopic] = useState('');
  const [subtopic, setSubtopic] = useState('');
  const [outcomes, setOutcomes] = useState('');
  const [activities, setActivities] = useState('');
  const [inquiry, setInquiry] = useState('');
  const [resources, setResources] = useState('');
  const [assessment, setAssessment] = useState('');
  const [remarks, setRemarks] = useState('');

  const myEntries = school.schemesOfWork.filter(
    (e) => e.teacherEmail.toLowerCase() === session.email.toLowerCase(),
  );

  function saveEntry(e: React.FormEvent) {
    e.preventDefault();
    const sub = subjects.includes(subject) ? subject : subjects[0] || '';
    if (!activeClass || !sub || !week.trim() || !topic.trim() || !subtopic.trim()) {
      toast('Enter class, subject, week, strand, and sub-strand.', 'error');
      return;
    }
    const entry: SchemeEntry = {
      id: uid('sw'),
      teacherEmail: session.email,
      teacherName: session.name,
      className: activeClass,
      subject: sub,
      term,
      year,
      week: week.trim(),
      lessons: lessons.trim(),
      topic: topic.trim(),
      subtopic: subtopic.trim(),
      outcomes: outcomes.trim(),
      activities: activities.trim(),
      inquiry: inquiry.trim(),
      resources: resources.trim(),
      assessment: assessment.trim(),
      remarks: remarks.trim(),
      updatedAt: new Date().toISOString(),
    };
    const next = { ...school, schemesOfWork: [...school.schemesOfWork, entry] };
    onUpdate(appendAudit(next, session, 'Saved scheme of work entry', `${sub} · ${week}`));
    setWeek('');
    setLessons('');
    setTopic('');
    setSubtopic('');
    setOutcomes('');
    setActivities('');
    setInquiry('');
    setResources('');
    setAssessment('');
    setRemarks('');
    toast('Scheme of work entry saved.', 'success');
  }

  function removeEntry(id: string) {
    onUpdate({
      ...school,
      schemesOfWork: school.schemesOfWork.filter((e) => e.id !== id),
    });
    toast('Entry removed.', 'info');
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Scheme of Work"
        description="Build your termly scheme of work strand by strand and print a clean landscape table."
        actions={
          myEntries.length > 0 ? (
            <Button
              variant="secondary"
              onClick={() =>
                openPrint(
                  `Scheme of Work — ${session.name}`,
                  <SchemePrintDocument school={school} entries={myEntries} />,
                )
              }
            >
              <Printer className="h-4 w-4" />
              Print Scheme
            </Button>
          ) : undefined
        }
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Panel title="Add Strand / Sub-strand">
          <form onSubmit={saveEntry} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Class">
                <select className={selectCls} value={activeClass} onChange={(e) => setCls(e.target.value)}>
                  {classes.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </Field>
              <Field label="Subject">
                <select
                  className={selectCls}
                  value={subjects.includes(subject) ? subject : subjects[0] || ''}
                  onChange={(e) => setSubject(e.target.value)}
                >
                  {subjects.map((sub) => (
                    <option key={sub}>{sub}</option>
                  ))}
                </select>
              </Field>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Term">
                <select className={selectCls} value={term} onChange={(e) => setTerm(e.target.value)}>
                  {TERMS.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </Field>
              <Field label="Year">
                <input className={inputCls} value={year} onChange={(e) => setYear(e.target.value)} />
              </Field>
              <Field label="Week">
                <input className={inputCls} value={week} onChange={(e) => setWeek(e.target.value)} placeholder="Week 1" required />
              </Field>
            </div>
            <Field label="Lessons / Duration">
              <input className={inputCls} value={lessons} onChange={(e) => setLessons(e.target.value)} placeholder="Lessons 1–3" />
            </Field>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Strand">
                <input className={inputCls} value={topic} onChange={(e) => setTopic(e.target.value)} required />
              </Field>
              <Field label="Sub-strand">
                <input className={inputCls} value={subtopic} onChange={(e) => setSubtopic(e.target.value)} required />
              </Field>
            </div>
            <Field label="Specific Learning Outcomes">
              <textarea className={textareaCls} rows={2} value={outcomes} onChange={(e) => setOutcomes(e.target.value)} />
            </Field>
            <Field label="Learning Experiences / Activities">
              <textarea className={textareaCls} rows={2} value={activities} onChange={(e) => setActivities(e.target.value)} />
            </Field>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Key Inquiry Questions">
                <input className={inputCls} value={inquiry} onChange={(e) => setInquiry(e.target.value)} />
              </Field>
              <Field label="Learning Resources">
                <input className={inputCls} value={resources} onChange={(e) => setResources(e.target.value)} />
              </Field>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Assessment Methods">
                <input className={inputCls} value={assessment} onChange={(e) => setAssessment(e.target.value)} />
              </Field>
              <Field label="Remarks">
                <input className={inputCls} value={remarks} onChange={(e) => setRemarks(e.target.value)} />
              </Field>
            </div>
            <Button type="submit">Save Entry</Button>
          </form>
        </Panel>

        <Panel title="Saved Entries" subtitle={`${myEntries.length} sub-strand(s)`}>
          <DataTable
            headers={['Term', 'Week', 'Subject', 'Strand', 'Sub-strand', 'Action']}
            rows={myEntries.map((e) => [
              e.term,
              e.week,
              e.subject,
              e.topic,
              e.subtopic,
              <Button
                key={e.id}
                variant="ghost"
                size="sm"
                className="text-red-700"
                onClick={() => removeEntry(e.id)}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>,
            ])}
            emptyText="No scheme of work entries saved yet."
          />
        </Panel>
      </div>
    </div>
  );
}

export function CompetenciesModule({
  school,
  session,
  onUpdate,
}: {
  school: SchoolData;
  session: SessionIdentity;
  onUpdate: (next: SchoolData) => void;
}) {
  const { toast } = useUI();
  const students = useMemo(() => getAccessibleStudents(school, session), [school, session]);
  const [adm, setAdm] = useState(students[0]?.adm || '');
  const [subject, setSubject] = useState('');
  const [strand, setStrand] = useState('');
  const [substrand, setSubstrand] = useState('');
  const [outcome, setOutcome] = useState('');
  const [level, setLevel] = useState('ME');

  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const st = students.find((x) => x.adm === adm);
    if (!st || !subject.trim() || !strand.trim() || !substrand.trim() || !outcome.trim()) {
      toast('Complete all competency fields.', 'error');
      return;
    }
    const next: SchoolData = {
      ...school,
      competencies: [
        ...school.competencies,
        {
          id: uid('cmp'),
          adm: st.adm,
          name: st.name,
          subject: subject.trim(),
          strand: strand.trim(),
          substrand: substrand.trim(),
          outcome: outcome.trim(),
          level,
          by: session.email,
          at: new Date().toISOString(),
        },
      ],
    };
    onUpdate(appendAudit(next, session, 'Recorded competency', `${st.adm} · ${subject}`));
    setStrand('');
    setSubstrand('');
    setOutcome('');
    toast('Competency record saved.', 'success');
  }

  return (
    <div className="space-y-6">
      <PageHeader title="CBC / CBE Competency Tracker" description="Log strands, substrands, learning outcomes, and achievement levels." />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Panel title="Record Competency">
          <form onSubmit={handleSave} className="space-y-3">
            <Field label="Learner">
              <select className={selectCls} value={adm} onChange={(e) => setAdm(e.target.value)} required>
                <option value="">Select learner</option>
                {students.map((st) => (
                  <option key={st.adm} value={st.adm}>
                    {st.name} ({st.adm})
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Learning Area / Subject">
              <input className={inputCls} value={subject} onChange={(e) => setSubject(e.target.value)} required />
            </Field>
            <Field label="Strand">
              <input className={inputCls} value={strand} onChange={(e) => setStrand(e.target.value)} required />
            </Field>
            <Field label="Sub-strand">
              <input className={inputCls} value={substrand} onChange={(e) => setSubstrand(e.target.value)} required />
            </Field>
            <Field label="Observed Learning Outcome">
              <textarea className={textareaCls} rows={2} value={outcome} onChange={(e) => setOutcome(e.target.value)} required />
            </Field>
            <Field label="Achievement Level">
              <select className={selectCls} value={level} onChange={(e) => setLevel(e.target.value)}>
                <option>EE</option>
                <option>ME</option>
                <option>AE</option>
                <option>BE</option>
                <option>Developing</option>
                <option>Achieved</option>
              </select>
            </Field>
            <Button type="submit" className="w-full">Save Competency</Button>
          </form>
        </Panel>
        <Panel title="Competency Records" className="lg:col-span-2">
          <DataTable
            headers={['Learner', 'Subject', 'Strand / Sub-strand', 'Level', 'Outcome']}
            rows={school.competencies.slice().reverse().map((c) => [
              `${c.name} (${c.adm})`,
              c.subject,
              `${c.strand} / ${c.substrand}`,
              c.level,
              c.outcome,
            ])}
            emptyText="No competency records logged yet."
          />
        </Panel>
      </div>
    </div>
  );
}

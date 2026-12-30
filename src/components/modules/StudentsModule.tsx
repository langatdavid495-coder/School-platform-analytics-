import React, { useMemo, useState } from 'react';
import { Pencil, Printer, Trash2 } from 'lucide-react';
import { hashSecret } from '../../lib/crypto';
import { appendAudit, getAccessibleClasses, getAccessibleStudents } from '../../lib/storage';
import { PATHWAYS, SchoolData, SessionIdentity, StudentRecord } from '../../types/kirwa';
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

export function StudentsModule({
  school,
  session,
  onUpdate,
}: {
  school: SchoolData;
  session: SessionIdentity;
  onUpdate: (next: SchoolData) => void;
}) {
  const { toast, confirm, openPrint } = useUI();
  const classes = useMemo(() => getAccessibleClasses(school, session), [school, session]);
  const [selectedClass, setSelectedClass] = useState(classes[0] || '');
  const [filter, setFilter] = useState('');

  const [adm, setAdm] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [assessmentNumber, setAssessmentNumber] = useState('');
  const [pathway, setPathway] = useState<string>(PATHWAYS[0]);
  const [pin, setPin] = useState('');

  const [editing, setEditing] = useState<StudentRecord | null>(null);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editAssessment, setEditAssessment] = useState('');

  const activeClass = school.classes[selectedClass] ? selectedClass : classes[0] || '';
  const activeSystem = school.classes[activeClass]?.system;
  const students = useMemo(() => {
    const all = getAccessibleStudents(school, session);
    const q = filter.trim().toLowerCase();
    return all.filter((s) =>
      !q ? true : `${s.name} ${s.adm} ${s.className} ${s.parentPhone || ''}`.toLowerCase().includes(q),
    );
  }, [school, session, filter]);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!activeClass || !school.classes[activeClass]) {
      toast('Select a registered class first.', 'error');
      return;
    }
    const cleanAdm = adm.trim();
    const cleanName = name.trim();
    if (!cleanAdm || !cleanName) {
      toast('Enter admission number and learner name.', 'error');
      return;
    }
    const duplicate = Object.values(school.classes).some((c) => Boolean(c.students[cleanAdm]));
    if (duplicate) {
      toast(`Admission number ${cleanAdm} already exists.`, 'error');
      return;
    }
    if (pin && pin.length < 4) {
      toast('Learner PIN must be at least 4 characters.', 'error');
      return;
    }

    const pinHash = pin ? await hashSecret(pin) : undefined;
    const student: StudentRecord = {
      adm: cleanAdm,
      name: cleanName,
      className: activeClass,
      parentPhone: phone.trim(),
      assessmentNumber: activeSystem === 'CBC' ? assessmentNumber.trim() : '',
      pathway: activeSystem === 'CBC' ? pathway : '',
      pinHash,
      marks: {},
    };

    const next: SchoolData = {
      ...school,
      classes: {
        ...school.classes,
        [activeClass]: {
          ...school.classes[activeClass],
          students: {
            ...school.classes[activeClass].students,
            [cleanAdm]: student,
          },
        },
      },
    };
    onUpdate(appendAudit(next, session, 'Registered learner', `${cleanName} (${cleanAdm})`));
    setAdm('');
    setName('');
    setPhone('');
    setAssessmentNumber('');
    setPin('');
    toast(`Registered ${cleanName}.`, 'success');
  }

  function startEdit(st: StudentRecord) {
    setEditing(st);
    setEditName(st.name);
    setEditPhone(st.parentPhone || '');
    setEditAssessment(st.assessmentNumber || '');
  }

  function saveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editing || !editName.trim()) return;
    const cls = school.classes[editing.className];
    if (!cls) return;
    const next: SchoolData = {
      ...school,
      classes: {
        ...school.classes,
        [editing.className]: {
          ...cls,
          students: {
            ...cls.students,
            [editing.adm]: {
              ...cls.students[editing.adm],
              name: editName.trim(),
              parentPhone: editPhone.trim(),
              assessmentNumber: editAssessment.trim(),
            },
          },
        },
      },
    };
    onUpdate(appendAudit(next, session, 'Updated learner', editing.adm));
    setEditing(null);
    toast('Learner updated.', 'success');
  }

  async function handleDelete(st: StudentRecord) {
    const ok = await confirm({
      title: `Remove ${st.name}?`,
      description: `Removes admission number ${st.adm} from ${st.className}.`,
      confirmLabel: 'Delete Learner',
      danger: true,
    });
    if (!ok) return;
    const cls = school.classes[st.className];
    if (!cls) return;
    const updatedStudents = { ...cls.students };
    delete updatedStudents[st.adm];
    const next: SchoolData = {
      ...school,
      classes: {
        ...school.classes,
        [st.className]: { ...cls, students: updatedStudents },
      },
    };
    onUpdate(appendAudit(next, session, 'Deleted learner', `${st.name} (${st.adm})`));
    toast('Learner removed.', 'success');
  }

  function printRoster() {
    openPrint(
      `Learner Roster — ${school.profile.name}`,
      <div className="print-sheet rounded-lg border border-slate-300 bg-white p-6">
        <h1 className="text-center text-xl font-bold">{school.profile.name}</h1>
        <p className="mb-4 text-center text-xs text-slate-600">
          Learner Roster · {students.length} learner(s) · {new Date().toLocaleDateString()}
        </p>
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="bg-slate-100">
              <th className="border border-slate-300 px-2 py-1.5 text-left">ADM</th>
              <th className="border border-slate-300 px-2 py-1.5 text-left">Learner Name</th>
              <th className="border border-slate-300 px-2 py-1.5 text-left">Class</th>
              <th className="border border-slate-300 px-2 py-1.5 text-left">Assessment No</th>
              <th className="border border-slate-300 px-2 py-1.5 text-left">Parent Phone</th>
            </tr>
          </thead>
          <tbody>
            {students.map((st) => (
              <tr key={st.adm}>
                <td className="border border-slate-300 px-2 py-1 font-mono tabular-nums">{st.adm}</td>
                <td className="border border-slate-300 px-2 py-1">{st.name}</td>
                <td className="border border-slate-300 px-2 py-1">{st.className}</td>
                <td className="border border-slate-300 px-2 py-1 font-mono">{st.assessmentNumber || '—'}</td>
                <td className="border border-slate-300 px-2 py-1 font-mono">{st.parentPhone || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>,
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Students"
        description="Register learners, manage admission records, and print class rosters."
        actions={
          students.length > 0 ? (
            <Button variant="secondary" onClick={printRoster}>
              <Printer className="h-4 w-4" />
              Print Roster
            </Button>
          ) : undefined
        }
      />

      {session.role === 'CT' && (
        <ReleasedDocumentsPanel school={school} session={session} />
      )}

      {classes.length === 0 ? (
        <EmptyState
          title="No classes available"
          description="Register at least one class stream in School Setup before adding learners."
        />
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <Panel title="Register Learner">
            <form onSubmit={handleAdd} className="space-y-3.5">
              <Field label="Class / Stream">
                <select
                  className={selectCls}
                  value={activeClass}
                  onChange={(e) => setSelectedClass(e.target.value)}
                >
                  {classes.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </Field>
              <Field label="Admission Number">
                <input
                  className={`${inputCls} font-mono`}
                  value={adm}
                  onChange={(e) => setAdm(e.target.value)}
                  placeholder="e.g. ADM-101"
                  required
                />
              </Field>
              <Field label="Learner Full Name">
                <input
                  className={inputCls}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Full name"
                  required
                />
              </Field>
              {activeSystem === 'CBC' && (
                <>
                  <Field label="CBC Assessment Number">
                    <input
                      className={`${inputCls} font-mono`}
                      value={assessmentNumber}
                      onChange={(e) => setAssessmentNumber(e.target.value)}
                      placeholder="Optional assessment ID"
                    />
                  </Field>
                  <Field label="Pathway">
                    <select
                      className={selectCls}
                      value={pathway}
                      onChange={(e) => setPathway(e.target.value)}
                    >
                      {PATHWAYS.map((p) => (
                        <option key={p}>{p}</option>
                      ))}
                    </select>
                  </Field>
                </>
              )}
              <Field label="Parent / Guardian Phone">
                <input
                  className={`${inputCls} font-mono`}
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="07XXXXXXXX"
                />
              </Field>
              <Field label="Learner Portal PIN (optional, 4+ chars)">
                <input
                  className={inputCls}
                  type="password"
                  value={pin}
                  onChange={(e) => setPin(e.target.value)}
                  placeholder="Allows learner sign-in"
                />
              </Field>
              <Button type="submit" className="w-full">
                Save Learner
              </Button>
            </form>
          </Panel>

          <Panel
            title="Learner Directory"
            subtitle={`${students.length} learner(s)`}
            className="lg:col-span-2"
            actions={
              <input
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs sm:w-56"
                placeholder="Filter by name, ADM, class..."
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              />
            }
          >
            <DataTable
              headers={['ADM', 'Learner', 'Class', 'Parent Phone', 'Actions']}
              rows={students.map((st) => [
                <span key={st.adm} className="font-mono text-xs tabular-nums">
                  {st.adm}
                </span>,
                <span key={`${st.adm}-n`} className="font-medium">
                  {st.name}
                </span>,
                st.className,
                <span key={`${st.adm}-p`} className="font-mono text-xs tabular-nums">
                  {st.parentPhone || '—'}
                </span>,
                <div key={`${st.adm}-a`} className="flex items-center gap-1">
                  <Button variant="ghost" size="sm" onClick={() => startEdit(st)}>
                    <Pencil className="h-3.5 w-3.5" />
                    Edit
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-red-700 hover:bg-red-50"
                    onClick={() => handleDelete(st)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>,
              ])}
              emptyText="No learners found."
            />
          </Panel>
        </div>
      )}

      {editing && (
        <div
          className="no-print fixed inset-0 z-[80] flex items-center justify-center bg-[#0F1F33]/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={saveEdit}
            className="w-full max-w-md space-y-4 rounded-xl border border-slate-200 bg-white p-6"
          >
            <h3 className="text-base font-semibold text-[#0F1F33]">Edit Learner ({editing.adm})</h3>
            <Field label="Full Name">
              <input
                className={inputCls}
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                required
              />
            </Field>
            <Field label="Parent Phone">
              <input
                className={inputCls}
                value={editPhone}
                onChange={(e) => setEditPhone(e.target.value)}
              />
            </Field>
            <Field label="Assessment Number">
              <input
                className={inputCls}
                value={editAssessment}
                onChange={(e) => setEditAssessment(e.target.value)}
              />
            </Field>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={() => setEditing(null)}>
                Cancel
              </Button>
              <Button type="submit">Save Changes</Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

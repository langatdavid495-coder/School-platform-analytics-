import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { Printer, Plus, Trash2, ShieldCheck, Ticket, Users, IdCard } from 'lucide-react';
import { SchoolData, SessionIdentity, ROLE_LABELS } from '../../types/kirwa';
import { getAccessibleClasses, uid } from '../../lib/storage';
import { systemLabel } from '../../lib/grading';
import {
  Button,
  Field,
  PageHeader,
  Panel,
  inputCls,
  selectCls,
  useUI,
} from '../UI';

type CardTab = 'student' | 'staff' | 'exam' | 'gate';

interface GatePass {
  id: string;
  adm: string;
  studentName: string;
  className: string;
  reason: string;
  departureTime: string;
  expectedReturn: string;
  authorizedBy: string;
  createdAt: string;
}

function useQrMap(entries: Array<{ key: string; payload: string }>) {
  const [map, setMap] = useState<Record<string, string>>({});

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const next: Record<string, string> = {};
      for (const item of entries.slice(0, 80)) {
        try {
          next[item.key] = await QRCode.toDataURL(item.payload, {
            width: 140,
            margin: 1,
            color: { dark: '#111827', light: '#FFFFFF' },
          });
        } catch {
          // ignore QR render errors
        }
      }
      if (!cancelled) setMap(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [entries]);

  return map;
}

export function CardsPassesModule({
  school,
  session,
}: {
  school: SchoolData;
  session: SessionIdentity;
}) {
  const { toast } = useUI();
  const [tab, setTab] = useState<CardTab>('student');
  const accessibleClasses = useMemo(() => getAccessibleClasses(school, session), [school, session]);
  const [classFilter, setClassFilter] = useState<string>('ALL');
  const [search, setSearch] = useState('');
  const [selectedExam, setSelectedExam] = useState<string>(school.exams[0]?.name || '');

  const passStorageKey = `kirwa_gate_passes_${school.code}`;
  const [passes, setPasses] = useState<GatePass[]>(() => {
    try {
      const raw = localStorage.getItem(passStorageKey);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(passStorageKey, JSON.stringify(passes));
    } catch {
      // ignore storage quota errors
    }
  }, [passes, passStorageKey]);

  const allStudents = useMemo(() => {
    const out: Array<{
      adm: string;
      name: string;
      className: string;
      system: 'CBC' | '844';
      parentPhone: string;
      pathway?: string;
      subjects: string[];
    }> = [];
    accessibleClasses.forEach((cn) => {
      const cls = school.classes[cn];
      if (!cls) return;
      Object.values(cls.students || {}).forEach((st) => {
        out.push({
          adm: st.adm,
          name: st.name,
          className: cn,
          system: cls.system,
          parentPhone: st.parentPhone || '',
          pathway: st.pathway || cls.pathway,
          subjects: cls.subjects || [],
        });
      });
    });
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }, [school, accessibleClasses]);

  const filteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allStudents.filter((st) => {
      if (classFilter !== 'ALL' && st.className !== classFilter) return false;
      if (q && !`${st.name} ${st.adm} ${st.className}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [allStudents, classFilter, search]);

  const filteredStaff = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = [
      {
        id: 'hoe',
        name: school.hoe.name,
        role: 'HOE' as const,
        email: school.hoe.email,
        phone: school.hoe.phone || '',
        detail: 'Head of Examination',
      },
      ...school.staff
        .filter((s) => s.status === 'APPROVED')
        .map((s) => ({
          id: s.id,
          name: s.name,
          role: s.role,
          email: s.email,
          phone: s.phone || '',
          detail: [s.className, s.subject].filter(Boolean).join(' · ') || ROLE_LABELS[s.role],
        })),
    ];
    return list.filter((s) => !q || `${s.name} ${s.email} ${s.role}`.toLowerCase().includes(q));
  }, [school, search]);

  // Gate pass form state
  const [passAdm, setPassAdm] = useState(allStudents[0]?.adm || '');
  const [passReason, setPassReason] = useState('Medical appointment');
  const [passDepart, setPassDepart] = useState(() => {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  });
  const [passReturn, setPassReturn] = useState('16:00');
  const [passAuth, setPassAuth] = useState(session.name);

  function addGatePass(e: React.FormEvent) {
    e.preventDefault();
    const st = allStudents.find((x) => x.adm === passAdm);
    if (!st) {
      toast('Select a learner first.', 'error');
      return;
    }
    if (!passReason.trim()) {
      toast('Enter a reason for the leave-out pass.', 'error');
      return;
    }
    const created: GatePass = {
      id: uid('gp'),
      adm: st.adm,
      studentName: st.name,
      className: st.className,
      reason: passReason.trim(),
      departureTime: passDepart,
      expectedReturn: passReturn,
      authorizedBy: passAuth.trim() || session.name,
      createdAt: new Date().toISOString(),
    };
    setPasses((prev) => [created, ...prev]);
    toast(`Gate pass issued for ${st.name}.`, 'success');
  }

  function removeGatePass(id: string) {
    setPasses((prev) => prev.filter((p) => p.id !== id));
  }

  const qrEntries = useMemo(() => {
    const sCode = school.code;
    if (tab === 'student') {
      return filteredStudents.map((st) => ({
        key: `stu:${st.adm}`,
        payload: JSON.stringify({ t: 'STU_ID', sc: sCode, adm: st.adm, cls: st.className }),
      }));
    }
    if (tab === 'staff') {
      return filteredStaff.map((s) => ({
        key: `stf:${s.id}`,
        payload: JSON.stringify({ t: 'STF_ID', sc: sCode, role: s.role, email: s.email }),
      }));
    }
    if (tab === 'exam') {
      const ex = selectedExam || 'Assessment';
      return filteredStudents.map((st) => ({
        key: `ex:${st.adm}`,
        payload: JSON.stringify({ t: 'EXAM_CARD', sc: sCode, adm: st.adm, exam: ex }),
      }));
    }
    return passes.map((p) => ({
      key: `gp:${p.id}`,
      payload: JSON.stringify({ t: 'GATE_PASS', sc: sCode, adm: p.adm, id: p.id }),
    }));
  }, [tab, filteredStudents, filteredStaff, passes, selectedExam, school.code]);

  const qrMap = useQrMap(qrEntries);
  const schoolName = school.profile.name || school.name;
  const activeExamLabel = selectedExam || school.profile.term || 'Term Assessment';

  return (
    <div className="space-y-6">
      <div className="no-print">
        <PageHeader
          title="ID Cards, Exam Cards & Gate Passes"
          description="Generate scannable QR student IDs, staff IDs, examination entry cards, and printable leave-out passes."
          actions={
            <Button onClick={() => window.print()}>
              <Printer className="h-4 w-4" />
              Print Cards (PDF)
            </Button>
          }
        />

        <div className="flex flex-wrap gap-2">
          {(
            [
              { id: 'student', label: 'Student ID Cards', icon: IdCard },
              { id: 'staff', label: 'Staff ID Cards', icon: Users },
              { id: 'exam', label: 'Exam Entry Cards', icon: Ticket },
              { id: 'gate', label: 'Gate / Leave-Out Passes', icon: ShieldCheck },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                tab === id
                  ? 'border-[#1E3A8A] bg-[#1E3A8A] text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Filters */}
      {tab !== 'gate' && (
        <Panel className="no-print">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {tab !== 'staff' && (
              <Field label="Class Filter">
                <select
                  className={selectCls}
                  value={classFilter}
                  onChange={(e) => setClassFilter(e.target.value)}
                >
                  <option value="ALL">All Accessible Classes ({allStudents.length})</option>
                  {accessibleClasses.map((cn) => (
                    <option key={cn} value={cn}>
                      {cn}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {tab === 'exam' && (
              <Field label="Examination">
                <select
                  className={selectCls}
                  value={selectedExam}
                  onChange={(e) => setSelectedExam(e.target.value)}
                >
                  {school.exams.length === 0 && <option value="">Current Term Assessment</option>}
                  {school.exams.map((ex) => (
                    <option key={ex.id} value={ex.name}>
                      {ex.name} ({ex.term})
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <Field label="Search">
              <input
                className={inputCls}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={tab === 'staff' ? 'Search name, role, or email' : 'Search name or ADM'}
              />
            </Field>
          </div>
          {tab !== 'staff' && filteredStudents.length > 80 && (
            <p className="mt-2 text-xs text-amber-700">
              Showing QR codes for the first 80 cards. Filter by class to print a specific stream.
            </p>
          )}
        </Panel>
      )}

      {/* Gate Pass Form */}
      {tab === 'gate' && (
        <Panel title="Issue New Gate / Leave-Out Pass" className="no-print">
          <form onSubmit={addGatePass} className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Field label="Learner">
              <select
                className={selectCls}
                value={passAdm}
                onChange={(e) => setPassAdm(e.target.value)}
                required
              >
                <option value="">Choose learner</option>
                {allStudents.map((st) => (
                  <option key={st.adm} value={st.adm}>
                    {st.name} ({st.adm})
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Reason">
              <input
                className={inputCls}
                value={passReason}
                onChange={(e) => setPassReason(e.target.value)}
                placeholder="Medical, home emergency, fees..."
                required
              />
            </Field>
            <Field label="Departure Time">
              <input
                className={inputCls}
                type="time"
                value={passDepart}
                onChange={(e) => setPassDepart(e.target.value)}
              />
            </Field>
            <Field label="Expected Return">
              <input
                className={inputCls}
                type="time"
                value={passReturn}
                onChange={(e) => setPassReturn(e.target.value)}
              />
            </Field>
            <Field label="Authorized By">
              <input
                className={inputCls}
                value={passAuth}
                onChange={(e) => setPassAuth(e.target.value)}
              />
            </Field>
            <div className="sm:col-span-2 lg:col-span-5 flex justify-end">
              <Button type="submit">
                <Plus className="h-4 w-4" />
                Issue Gate Pass
              </Button>
            </div>
          </form>
        </Panel>
      )}

      {/* Printable Grid */}
      <div className="print-sheet rounded-2xl bg-transparent">
        {tab === 'student' && (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {filteredStudents.slice(0, 80).map((st) => (
              <div
                key={st.adm}
                className="print-avoid-break overflow-hidden rounded-xl border border-slate-300 bg-white shadow-sm"
              >
                <div className="flex items-center justify-between bg-[#111827] px-3.5 py-2.5 text-white">
                  <div className="flex items-center gap-2 min-w-0">
                    {school.profile.logo && (
                      <img
                        src={school.profile.logo}
                        alt=""
                        className="h-7 w-7 rounded-full bg-white object-cover p-0.5 shrink-0"
                      />
                    )}
                    <div className="min-w-0">
                      <p className="truncate text-[11px] font-bold uppercase tracking-wide">
                        {schoolName}
                      </p>
                      <p className="text-[9px] text-teal-200">
                        STUDENT ID CARD · {systemLabel(st.system)}
                      </p>
                    </div>
                  </div>
                  <span className="font-mono text-[10px] font-semibold text-teal-300">
                    {school.code}
                  </span>
                </div>
                <div className="flex items-center gap-3 p-3.5">
                  <div className="flex h-16 w-14 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-100 text-xs font-bold text-slate-500">
                    {st.name
                      .split(' ')
                      .map((p) => p[0])
                      .join('')
                      .slice(0, 2)
                      .toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1 space-y-0.5 text-[11px]">
                    <p className="truncate text-sm font-bold text-[#111827]">{st.name}</p>
                    <p className="text-slate-700">
                      <span className="font-semibold">ADM:</span>{' '}
                      <span className="font-mono">{st.adm}</span>
                    </p>
                    <p className="text-slate-700">
                      <span className="font-semibold">Class:</span> {st.className}
                    </p>
                    {st.pathway && (
                      <p className="text-slate-600 truncate">
                        <span className="font-semibold">Pathway:</span> {st.pathway}
                      </p>
                    )}
                    {st.parentPhone && (
                      <p className="text-slate-500 font-mono text-[10px]">
                        Guardian: {st.parentPhone}
                      </p>
                    )}
                  </div>
                  <div className="shrink-0 text-center">
                    {qrMap[`stu:${st.adm}`] ? (
                      <img
                        src={qrMap[`stu:${st.adm}`]}
                        alt={`QR ${st.adm}`}
                        className="h-16 w-16 rounded border border-slate-200"
                      />
                    ) : (
                      <div className="h-16 w-16 rounded border border-slate-200 bg-slate-50" />
                    )}
                  </div>
                </div>
                <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-3.5 py-1.5 text-[9px] text-slate-500">
                  <span>{school.profile.term || 'Academic Year 2026'}</span>
                  <span>{school.profile.motto || 'Property of the School'}</span>
                </div>
              </div>
            ))}
            {filteredStudents.length === 0 && (
              <div className="col-span-full rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
                No learners match the current filter.
              </div>
            )}
          </div>
        )}

        {tab === 'staff' && (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {filteredStaff.map((s) => (
              <div
                key={s.id}
                className="print-avoid-break overflow-hidden rounded-xl border border-slate-300 bg-white shadow-sm"
              >
                <div className="flex items-center justify-between bg-[#1E3A8A] px-3.5 py-2.5 text-white">
                  <div className="flex items-center gap-2 min-w-0">
                    {school.profile.logo && (
                      <img
                        src={school.profile.logo}
                        alt=""
                        className="h-7 w-7 rounded-full bg-white object-cover p-0.5 shrink-0"
                      />
                    )}
                    <div className="min-w-0">
                      <p className="truncate text-[11px] font-bold uppercase tracking-wide">
                        {schoolName}
                      </p>
                      <p className="text-[9px] text-teal-100">OFFICIAL STAFF IDENTITY CARD</p>
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-3 p-3.5">
                  <div className="flex h-16 w-14 shrink-0 items-center justify-center rounded-lg border border-teal-200 bg-teal-50 text-xs font-bold text-[#1E3A8A]">
                    {s.name
                      .split(' ')
                      .map((p) => p[0])
                      .join('')
                      .slice(0, 2)
                      .toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1 space-y-0.5 text-[11px]">
                    <p className="truncate text-sm font-bold text-[#111827]">{s.name}</p>
                    <p className="font-semibold text-[#1E3A8A]">{ROLE_LABELS[s.role]}</p>
                    <p className="truncate text-slate-600">{s.detail}</p>
                    <p className="truncate font-mono text-[10px] text-slate-500">{s.email}</p>
                  </div>
                  <div className="shrink-0">
                    {qrMap[`stf:${s.id}`] ? (
                      <img
                        src={qrMap[`stf:${s.id}`]}
                        alt={`QR ${s.name}`}
                        className="h-16 w-16 rounded border border-slate-200"
                      />
                    ) : (
                      <div className="h-16 w-16 rounded border border-slate-200 bg-slate-50" />
                    )}
                  </div>
                </div>
                <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-3.5 py-1.5 text-[9px] text-slate-500">
                  <span>{school.profile.county || 'Kenya'}</span>
                  <span>Code: {school.code}</span>
                </div>
              </div>
            ))}
          </div>
        )}

        {tab === 'exam' && (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {filteredStudents.slice(0, 80).map((st) => (
              <div
                key={st.adm}
                className="print-avoid-break overflow-hidden rounded-xl border border-slate-300 bg-white shadow-sm"
              >
                <div className="flex items-center justify-between border-b border-slate-200 bg-[#F8FAFC] px-4 py-2.5">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wide text-[#111827]">
                      {schoolName}
                    </p>
                    <p className="text-[11px] font-semibold text-[#1E3A8A]">
                      EXAMINATION ENTRY CARD · {activeExamLabel}
                    </p>
                  </div>
                  <span className="rounded bg-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-800">
                    {systemLabel(st.system)}
                  </span>
                </div>
                <div className="flex items-start justify-between gap-3 p-4">
                  <div className="min-w-0 flex-1 space-y-1.5 text-xs">
                    <p className="text-sm font-bold text-[#111827]">{st.name}</p>
                    <p className="text-slate-700">
                      <span className="font-semibold">ADM:</span>{' '}
                      <span className="font-mono">{st.adm}</span> ·{' '}
                      <span className="font-semibold">Class:</span> {st.className}
                    </p>
                    <div>
                      <p className="text-[10px] font-semibold uppercase text-slate-500">
                        Registered Subjects ({st.subjects.length})
                      </p>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {st.subjects.map((sub) => (
                          <span
                            key={sub}
                            className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] text-slate-700"
                          >
                            {sub}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                  {qrMap[`ex:${st.adm}`] && (
                    <img
                      src={qrMap[`ex:${st.adm}`]}
                      alt={`Exam QR ${st.adm}`}
                      className="h-20 w-20 shrink-0 rounded border border-slate-200"
                    />
                  )}
                </div>
                <div className="grid grid-cols-2 gap-3 border-t border-slate-200 bg-slate-50 px-4 py-2 text-[10px] text-slate-600">
                  <span>Invigilator Sign: ____________________</span>
                  <span className="text-right">Date: {new Date().toLocaleDateString()}</span>
                </div>
              </div>
            ))}
          </div>
        )}

        {tab === 'gate' && (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {passes.map((p) => (
              <div
                key={p.id}
                className="print-avoid-break overflow-hidden rounded-xl border border-slate-300 bg-white shadow-sm"
              >
                <div className="flex items-center justify-between bg-[#111827] px-4 py-2.5 text-white">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wide">{schoolName}</p>
                    <p className="text-[10px] text-amber-300 font-semibold">
                      OFFICIAL LEAVE-OUT / GATE PASS
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeGatePass(p.id)}
                    className="no-print rounded p-1 text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
                    aria-label="Delete pass"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
                <div className="flex items-start justify-between gap-3 p-4 text-xs">
                  <div className="space-y-1 flex-1 min-w-0">
                    <p className="text-sm font-bold text-[#111827]">{p.studentName}</p>
                    <p className="text-slate-700">
                      <span className="font-semibold">ADM:</span>{' '}
                      <span className="font-mono">{p.adm}</span> · {p.className}
                    </p>
                    <p className="text-slate-700">
                      <span className="font-semibold">Reason:</span> {p.reason}
                    </p>
                    <p className="text-slate-700">
                      <span className="font-semibold">Out:</span> {p.departureTime} ·{' '}
                      <span className="font-semibold">Return:</span> {p.expectedReturn}
                    </p>
                    <p className="text-slate-500 text-[11px]">
                      Authorized by: {p.authorizedBy} ·{' '}
                      {new Date(p.createdAt).toLocaleDateString()}
                    </p>
                  </div>
                  {qrMap[`gp:${p.id}`] && (
                    <img
                      src={qrMap[`gp:${p.id}`]}
                      alt={`Gate Pass QR ${p.id}`}
                      className="h-20 w-20 shrink-0 rounded border border-slate-200"
                    />
                  )}
                </div>
                <div className="grid grid-cols-2 border-t border-slate-200 bg-slate-50 px-4 py-2 text-[10px] text-slate-600">
                  <span>Security Check Out: __________</span>
                  <span className="text-right">Return Sign: __________</span>
                </div>
              </div>
            ))}
            {passes.length === 0 && (
              <div className="col-span-full rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
                No gate passes issued yet. Use the form above to generate a scannable leave-out pass.
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

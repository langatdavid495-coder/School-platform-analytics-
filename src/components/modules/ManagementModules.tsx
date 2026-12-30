import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Copy, Download, Printer, Send, Trash2, Upload, Volume2 } from 'lucide-react';
import { computeLearnerFeeBalance, downloadCsv, downloadSchoolBackup, normalizeKenyaPhone, systemLabel } from '../../lib/grading';
import {
  appendAudit,
  getAccessibleStudents,
  loadSchools,
  normalizeSchool,
  uid,
} from '../../lib/storage';
import {
  CalendarEvent,
  CurriculumSystem,
  DAYS,
  ROLE_LABELS,
  SchoolData,
  SessionIdentity,
} from '../../types/kirwa';
import { CertificateDocument } from '../PrintDocuments';
import {
  Button,
  DataTable,
  Field,
  PageHeader,
  Panel,
  StatCard,
  inputCls,
  selectCls,
  textareaCls,
  useUI,
} from '../UI';

function collectMarks(school: SchoolData) {
  const out: Array<{ cn: string; adm: string; name: string; exam: string; sub: string; pct: number }> = [];
  Object.entries(school.classes).forEach(([cn, c]) => {
    Object.values(c.students).forEach((st) => {
      Object.entries(st.marks || {}).forEach(([exam, subs]) => {
        Object.entries(subs).forEach(([sub, m]) => {
          out.push({ cn, adm: st.adm, name: st.name, exam, sub, pct: Number(m.pct || 0) });
        });
      });
    });
  });
  return out;
}

function avg(arr: number[]): number {
  return arr.length ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : 0;
}

export function IntelligenceModule({ school, session }: { school: SchoolData; session: SessionIdentity }) {
  const students = useMemo(() => getAccessibleStudents(school, session), [school, session]);
  const marks = useMemo(() => collectMarks(school), [school]);
  const overallMean = avg(marks.map((m) => m.pct));

  const classChartData = useMemo(
    () =>
      Object.keys(school.classes).map((cn) => ({
        name: cn.length > 14 ? cn.slice(0, 14) + '…' : cn,
        mean: avg(marks.filter((m) => m.cn === cn).map((m) => m.pct)),
      })),
    [school.classes, marks],
  );

  const subjectChartData = useMemo(() => {
    const map: Record<string, number[]> = {};
    marks.forEach((m) => {
      if (!map[m.sub]) map[m.sub] = [];
      map[m.sub].push(m.pct);
    });
    return Object.entries(map)
      .map(([name, vals]) => ({ name: name.length > 12 ? name.slice(0, 12) + '…' : name, mean: avg(vals) }))
      .sort((a, b) => b.mean - a.mean);
  }, [marks]);

  const supportList = useMemo(
    () =>
      students
        .map((st) => {
          const vals = marks.filter((m) => m.adm === st.adm).map((m) => m.pct);
          return { st, mean: avg(vals), count: vals.length };
        })
        .filter((x) => x.count > 0 && x.mean < 40)
        .sort((a, b) => a.mean - b.mean),
    [students, marks],
  );

  const admCounts: Record<string, number> = {};
  students.forEach((s) => {
    admCounts[s.adm] = (admCounts[s.adm] || 0) + 1;
  });
  const duplicateAdms = Object.entries(admCounts).filter(([, n]) => n > 1).length;
  const learnersWithMarks = new Set(marks.map((m) => m.adm)).size;
  const paid = school.fees.payments.reduce((a, p) => a + p.amount, 0);
  const scheduled = school.fees.structures.reduce(
    (sum, f) => sum + students.filter((s) => s.className === f.className).length * f.amount,
    0,
  );
  const coverage = students.length ? Math.round((learnersWithMarks / students.length) * 100) : 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Intelligence Centre"
        description="School-wide academic averages, subject rankings, learning support flags, and data quality checks."
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Registered Learners" value={students.length} />
        <StatCard label="Overall Mean" value={marks.length ? `${overallMean}%` : '—'} meta={`${marks.length} mark entries`} />
        <StatCard label="Academic Coverage" value={`${coverage}%`} meta={`${learnersWithMarks} learners with marks`} />
        <StatCard label="Fees Collected" value={`KSh ${paid.toLocaleString('en-KE')}`} meta={`Scheduled: KSh ${scheduled.toLocaleString('en-KE')}`} />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Panel title="Class Performance (%)" subtitle="Mean score per registered class">
          {classChartData.length === 0 ? (
            <p className="py-10 text-center text-xs text-slate-500">No classes or marks recorded yet.</p>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={classChartData} margin={{ top: 8, right: 12, left: -12, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#475569' }} />
                  <Tooltip />
                  <Bar dataKey="mean" fill="#0F627A" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Panel>

        <Panel title="Subject Performance (%)" subtitle="Ranked highest to lowest">
          {subjectChartData.length === 0 ? (
            <p className="py-10 text-center text-xs text-slate-500">No subject marks recorded yet.</p>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={subjectChartData} margin={{ top: 8, right: 12, left: -12, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#475569' }} />
                  <Tooltip />
                  <Bar dataKey="mean" fill="#15803D" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Panel>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Panel title="Learning Support Watchlist" subtitle="Learners with a recorded mean below 40%">
          <DataTable
            headers={['Learner', 'ADM', 'Class', 'Mean %', 'Entries']}
            numericCols={[3, 4]}
            rows={supportList.map((x) => [x.st.name, x.st.adm, x.st.className, `${x.mean}%`, x.count])}
            emptyText="No learners currently below 40%."
          />
        </Panel>

        <Panel title="Data Quality Monitor" subtitle="Pre-release checks">
          <div className="grid grid-cols-2 gap-3">
            <StatCard label="Duplicate ADMs" value={duplicateAdms} />
            <StatCard label="Without Marks" value={Math.max(0, students.length - learnersWithMarks)} />
            <StatCard label="Invalid Marks" value={marks.filter((m) => m.pct < 0 || m.pct > 100).length} />
            <StatCard label="Assessments" value={school.exams.length} />
          </div>
        </Panel>
      </div>
    </div>
  );
}

export function TeacherAnalyticsModule({ school }: { school: SchoolData }) {
  const marks = collectMarks(school);
  const rows = school.staff
    .filter((s) => s.status === 'APPROVED' && ['TR', 'CT', 'HOD'].includes(s.role))
    .map((t) => {
      const relevant = marks.filter(
        (m) =>
          (!t.className || m.cn === t.className) &&
          (!t.subject || m.sub.toLowerCase() === t.subject.toLowerCase()),
      );
      return [t.name, ROLE_LABELS[t.role], t.className || 'All', t.subject || 'All', relevant.length, `${avg(relevant.map((r) => r.pct))}%`];
    });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Teacher Performance Summary"
        description="Assessment-based mark summary for assigned teaching staff."
        actions={
          <Button
            variant="secondary"
            onClick={() =>
              downloadCsv(`${school.code}_Teacher_Analysis.csv`, [
                ['Teacher', 'Role', 'Class', 'Subject', 'Marks', 'Mean %'],
                ...rows.map((r) => r.map(String)),
              ])
            }
          >
            <Download className="h-4 w-4" />
            Export CSV
          </Button>
        }
      />
      <Panel>
        <DataTable
          headers={['Teacher', 'Role', 'Class', 'Subject', 'Marks Count', 'Mean %']}
          numericCols={[4, 5]}
          rows={rows}
          emptyText="No teaching staff assigned yet."
        />
      </Panel>
    </div>
  );
}

export function TimetableModule({
  school,
  session,
  onUpdate,
}: {
  school: SchoolData;
  session: SessionIdentity;
  onUpdate: (next: SchoolData) => void;
}) {
  const { toast } = useUI();
  const classes = Object.keys(school.classes);
  const teachers = [
    school.hoe.name,
    ...school.staff.filter((s) => s.status === 'APPROVED').map((s) => s.name),
  ];
  const [day, setDay] = useState<string>(DAYS[0]);
  const [period, setPeriod] = useState('');
  const [className, setClassName] = useState(classes[0] || '');
  const [subject, setSubject] = useState('');
  const [teacher, setTeacher] = useState(teachers[0] || '');
  const [room, setRoom] = useState('');

  function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!period.trim() || !className || !subject.trim() || !teacher) {
      toast('Complete day, period, class, subject, and teacher.', 'error');
      return;
    }
    const clash = school.timetable.find(
      (t) =>
        t.day === day &&
        t.period.trim() === period.trim() &&
        (t.className === className || t.teacher === teacher || (room.trim() && t.room === room.trim())),
    );
    if (clash) {
      toast('Timetable clash detected: class, teacher, or room is already booked at this slot.', 'error');
      return;
    }
    const next: SchoolData = {
      ...school,
      timetable: [
        ...school.timetable,
        { id: uid('tt'), day, period: period.trim(), className, subject: subject.trim(), teacher, room: room.trim() },
      ],
    };
    onUpdate(appendAudit(next, session, 'Added timetable lesson', `${day} ${period} · ${className}`));
    setPeriod('');
    setSubject('');
    setRoom('');
    toast('Lesson added.', 'success');
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Smart Timetable" description="Automatically prevents class, teacher, and room clashes." />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Panel title="Add Lesson">
          <form onSubmit={handleAdd} className="space-y-3">
            <Field label="Day">
              <select className={selectCls} value={day} onChange={(e) => setDay(e.target.value)}>
                {DAYS.map((d) => (
                  <option key={d}>{d}</option>
                ))}
              </select>
            </Field>
            <Field label="Period / Time">
              <input className={inputCls} value={period} onChange={(e) => setPeriod(e.target.value)} placeholder="08:00–08:40" required />
            </Field>
            <Field label="Class">
              <select className={selectCls} value={className} onChange={(e) => setClassName(e.target.value)}>
                {classes.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </Field>
            <Field label="Subject">
              <input className={inputCls} value={subject} onChange={(e) => setSubject(e.target.value)} required />
            </Field>
            <Field label="Teacher">
              <select className={selectCls} value={teacher} onChange={(e) => setTeacher(e.target.value)}>
                {teachers.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </Field>
            <Field label="Room">
              <input className={inputCls} value={room} onChange={(e) => setRoom(e.target.value)} placeholder="Room 3" />
            </Field>
            <Button type="submit" className="w-full">Add Lesson</Button>
          </form>
        </Panel>
        <Panel title="Weekly Schedule" className="lg:col-span-2">
          <DataTable
            headers={['Day', 'Time', 'Class', 'Subject', 'Teacher', 'Room', 'Action']}
            rows={school.timetable.map((t) => [
              t.day,
              t.period,
              t.className,
              t.subject,
              t.teacher,
              t.room || '—',
              <Button
                key={t.id}
                variant="ghost"
                size="sm"
                className="text-red-700"
                onClick={() =>
                  onUpdate({ ...school, timetable: school.timetable.filter((x) => x.id !== t.id) })
                }
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>,
            ])}
            emptyText="No timetable lessons scheduled yet."
          />
        </Panel>
      </div>
    </div>
  );
}

export function InventoryModule({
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
  const [category, setCategory] = useState('');
  const [qty, setQty] = useState(1);
  const [location, setLocation] = useState('');

  function addItem(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || qty < 0) return;
    const next: SchoolData = {
      ...school,
      inventory: [
        ...school.inventory,
        { id: uid('inv'), name: name.trim(), category: category.trim(), qty, location: location.trim(), updatedAt: new Date().toISOString() },
      ],
    };
    onUpdate(appendAudit(next, session, 'Added inventory item', name.trim()));
    setName('');
    setCategory('');
    setQty(1);
    setLocation('');
    toast('Item added to stock register.', 'success');
  }

  function adjustQty(id: string, delta: number) {
    onUpdate({
      ...school,
      inventory: school.inventory.map((i) =>
        i.id === id ? { ...i, qty: Math.max(0, i.qty + delta), updatedAt: new Date().toISOString() } : i,
      ),
    });
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Inventory Management" description="Track textbooks, laboratory apparatus, ICT equipment, and school stock." />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Panel title="Add Item">
          <form onSubmit={addItem} className="space-y-3">
            <Field label="Item Name">
              <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} required />
            </Field>
            <Field label="Category">
              <input className={inputCls} value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Textbooks, Lab, ICT" />
            </Field>
            <Field label="Quantity">
              <input className={`${inputCls} font-mono`} type="number" min={0} value={qty} onChange={(e) => setQty(Number(e.target.value))} />
            </Field>
            <Field label="Location">
              <input className={inputCls} value={location} onChange={(e) => setLocation(e.target.value)} />
            </Field>
            <Button type="submit" className="w-full">Add Item</Button>
          </form>
        </Panel>
        <Panel title="Stock Register" className="lg:col-span-2">
          <DataTable
            headers={['Item', 'Category', 'Qty', 'Location', 'Adjust']}
            numericCols={[2]}
            rows={school.inventory.map((i) => [
              i.name,
              i.category || '—',
              i.qty,
              i.location || '—',
              <div key={i.id} className="flex items-center gap-1">
                <Button variant="secondary" size="sm" onClick={() => adjustQty(i.id, -1)}>-</Button>
                <Button variant="secondary" size="sm" onClick={() => adjustQty(i.id, 1)}>+</Button>
              </div>,
            ])}
            emptyText="No inventory items recorded."
          />
        </Panel>
      </div>
    </div>
  );
}

export function CommunicationModule({
  school,
  session,
  onUpdate,
}: {
  school: SchoolData;
  session: SessionIdentity;
  onUpdate: (next: SchoolData) => void;
}) {
  const { toast } = useUI();
  const [message, setMessage] = useState('');
  const [audience, setAudience] = useState<'All school' | 'Parents' | 'Learners' | 'Staff'>('All school');

  function publish(e: React.FormEvent) {
    e.preventDefault();
    if (!message.trim()) return;
    const next: SchoolData = {
      ...school,
      announcements: [
        ...school.announcements,
        { id: uid('ann'), message: message.trim(), audience, by: session.name, at: new Date().toISOString() },
      ],
    };
    onUpdate(appendAudit(next, session, 'Published announcement', audience));
    setMessage('');
    toast('Announcement published.', 'success');
  }

  const [bulkSegment, setBulkSegment] = useState<'defaulters' | 'absent' | 'results' | 'class'>('defaulters');
  const classNames = Object.keys(school.classes || {});
  const [bulkClass, setBulkClass] = useState<string>(classNames[0] || '');
  const [bulkTemplate, setBulkTemplate] = useState<string>('');

  const defaultTemplates = {
    defaulters: (name: string, adm: string, cls: string, extra: string) =>
      `Dear Parent of ${name} (ADM ${adm}, ${cls}), ${school.profile.name || school.name} reminds you of an outstanding fee balance of KSh ${extra}. Kindly clear promptly via M-Pesa / Bank. Thank you.`,
    absent: (name: string, adm: string, cls: string) =>
      `Dear Parent of ${name} (ADM ${adm}, ${cls}), our register shows your child was absent today (${new Date().toLocaleDateString()}). Please contact ${school.profile.name || school.name} if this was unplanned.`,
    results: (name: string, adm: string, cls: string, extra: string) =>
      `Dear Parent of ${name} (ADM ${adm}, ${cls}), official results for ${extra || school.profile.term} have been released at ${school.profile.name || school.name}. Log in to the Parent Portal to view the report form.`,
    class: (name: string, adm: string, cls: string) =>
      `Dear Parent of ${name} (ADM ${adm}, ${cls}), greeting from ${school.profile.name || school.name}. ${bulkTemplate.trim() || 'Please note our upcoming school update on the portal.'}`,
  };

  const bulkRecipients = useMemo(() => {
    const todayStr = new Date().toISOString().slice(0, 10);
    const allStudents = Object.entries(school.classes || {}).flatMap(([cn, cls]) =>
      Object.values(cls.students || {}).map((st) => ({ st, className: cn })),
    );
    const rows: Array<{ adm: string; name: string; className: string; phone: string; message: string }> = [];
    const latestReleased = [...school.exams].reverse().find((e) => e.released)?.name || school.profile.term;

    allStudents.forEach(({ st, className }) => {
      const phone = normalizeKenyaPhone(
        st.parentPhone || school.parents.find((p) => p.adm === st.adm)?.phone || '',
      );
      if (bulkSegment === 'defaulters') {
        const bal = computeLearnerFeeBalance(school, st.adm, className).balance;
        if (bal <= 0) return;
        rows.push({
          adm: st.adm,
          name: st.name,
          className,
          phone,
          message: defaultTemplates.defaulters(st.name, st.adm, className, bal.toLocaleString('en-KE')),
        });
      } else if (bulkSegment === 'absent') {
        const isAbs = school.attendance.some(
          (a) => a.adm === st.adm && a.status === 'Absent' && (a.date || '').startsWith(todayStr),
        );
        if (!isAbs) return;
        rows.push({
          adm: st.adm,
          name: st.name,
          className,
          phone,
          message: defaultTemplates.absent(st.name, st.adm, className),
        });
      } else if (bulkSegment === 'results') {
        if (bulkClass && className !== bulkClass) return;
        rows.push({
          adm: st.adm,
          name: st.name,
          className,
          phone,
          message: defaultTemplates.results(st.name, st.adm, className, latestReleased),
        });
      } else if (bulkSegment === 'class') {
        if (bulkClass && className !== bulkClass) return;
        rows.push({
          adm: st.adm,
          name: st.name,
          className,
          phone,
          message: defaultTemplates.class(st.name, st.adm, className),
        });
      }
    });
    return rows;
  }, [school, bulkSegment, bulkClass, bulkTemplate]);

  const validPhones = bulkRecipients.map((r) => r.phone).filter(Boolean);

  function copyBulkPhones() {
    if (validPhones.length === 0) {
      toast('No valid parent phone numbers in this segment.', 'error');
      return;
    }
    navigator.clipboard
      ?.writeText(validPhones.join(', '))
      .then(() => toast(`Copied ${validPhones.length} phone number(s).`, 'success'))
      .catch(() => toast('Could not access clipboard.', 'error'));
  }

  function copyBulkMessages() {
    if (bulkRecipients.length === 0) {
      toast('No recipients in this segment.', 'error');
      return;
    }
    const text = bulkRecipients
      .map((r) => `${r.phone || 'NO-PHONE'} | ${r.name} (${r.adm}): ${r.message}`)
      .join('\n\n');
    navigator.clipboard
      ?.writeText(text)
      .then(() => toast(`Copied ${bulkRecipients.length} personalized message(s).`, 'success'))
      .catch(() => toast('Could not access clipboard.', 'error'));
  }

  function exportSmsCsv() {
    if (bulkRecipients.length === 0) {
      toast('No recipients to export.', 'error');
      return;
    }
    downloadCsv(`Bulk_Parent_Alerts_${bulkSegment}.csv`, [
      ['PHONE', 'ADM', 'LEARNER', 'CLASS', 'MESSAGE'],
      ...bulkRecipients.map((r) => [r.phone, r.adm, r.name, r.className, r.message]),
    ]);
    toast('SMS dispatch CSV downloaded.', 'success');
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Communication Centre" description="Publish notices and prepare targeted bulk SMS / parent alerts inside this workspace." />
      <Panel title="New Announcement">
        <form onSubmit={publish} className="space-y-3">
          <Field label="Audience">
            <select
              className={`${selectCls} max-w-xs`}
              value={audience}
              onChange={(e) => setAudience(e.target.value as typeof audience)}
            >
              <option>All school</option>
              <option>Parents</option>
              <option>Learners</option>
              <option>Staff</option>
            </select>
          </Field>
          <Field label="Message">
            <textarea className={textareaCls} rows={3} value={message} onChange={(e) => setMessage(e.target.value)} required />
          </Field>
          <Button type="submit">Publish Notice</Button>
        </form>
      </Panel>

      <Panel
        title="Bulk Parent Alerts (SMS / Dispatch Export)"
        subtitle="Automatically filter guardians by fee balance, daily absence, released results, or class stream."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={copyBulkPhones}>
              <Copy className="h-3.5 w-3.5" />
              Copy Phones ({validPhones.length})
            </Button>
            <Button variant="secondary" size="sm" onClick={copyBulkMessages}>
              <Copy className="h-3.5 w-3.5" />
              Copy Messages
            </Button>
            <Button size="sm" onClick={exportSmsCsv}>
              <Download className="h-3.5 w-3.5" />
              Download SMS CSV
            </Button>
          </div>
        }
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 mb-4">
          <Field label="Target Audience">
            <select
              className={selectCls}
              value={bulkSegment}
              onChange={(e) => setBulkSegment(e.target.value as typeof bulkSegment)}
            >
              <option value="defaulters">Fee Defaulters (Balance &gt; 0)</option>
              <option value="absent">Absent Today</option>
              <option value="results">Released Results Notice</option>
              <option value="class">Entire Class Broadcast</option>
            </select>
          </Field>
          {(bulkSegment === 'class' || bulkSegment === 'results') && (
            <Field label="Class Stream">
              <select
                className={selectCls}
                value={bulkClass}
                onChange={(e) => setBulkClass(e.target.value)}
              >
                <option value="">All Classes</option>
                {classNames.map((cn) => (
                  <option key={cn} value={cn}>
                    {cn}
                  </option>
                ))}
              </select>
            </Field>
          )}
          {bulkSegment === 'class' && (
            <Field label="Custom Class Message">
              <input
                className={inputCls}
                value={bulkTemplate}
                onChange={(e) => setBulkTemplate(e.target.value)}
                placeholder="e.g. Parents meeting this Friday at 9 AM."
              />
            </Field>
          )}
        </div>
        <DataTable
          headers={['Learner', 'ADM', 'Class', 'Parent Phone', 'Message Preview']}
          rows={bulkRecipients.slice(0, 40).map((r) => [
            r.name,
            <span key={`a-${r.adm}`} className="font-mono text-xs">{r.adm}</span>,
            r.className,
            <span key={`p-${r.adm}`} className="font-mono text-xs">{r.phone || 'Missing'}</span>,
            <span key={`m-${r.adm}`} className="text-xs text-slate-600">{r.message}</span>,
          ])}
          emptyText="No matching guardians found for this alert segment."
        />
      </Panel>

      <Panel title="Published Notices">
        <DataTable
          headers={['Date', 'Audience', 'Message', 'Posted By']}
          rows={school.announcements.slice().reverse().map((a) => [
            new Date(a.at).toLocaleString(),
            a.audience,
            a.message,
            a.by,
          ])}
          emptyText="No notices published yet."
        />
      </Panel>
    </div>
  );
}

export function CalendarModule({
  school,
  session,
  onUpdate,
}: {
  school: SchoolData;
  session: SessionIdentity;
  onUpdate: (next: SchoolData) => void;
}) {
  const { toast } = useUI();
  const [title, setTitle] = useState('');
  const [date, setDate] = useState('');
  const [type, setType] = useState<CalendarEvent['type']>('Term dates');
  const [details, setDetails] = useState('');

  function addEvent(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || !date) return;
    const next: SchoolData = {
      ...school,
      calendar: [...school.calendar, { id: uid('cal'), title: title.trim(), date, type, details: details.trim() }],
    };
    onUpdate(appendAudit(next, session, 'Added calendar event', title.trim()));
    setTitle('');
    setDate('');
    setDetails('');
    toast('Event added.', 'success');
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Academic Calendar" description="Schedule term dates, examinations, meetings, and school events." />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Panel title="Add Event">
          <form onSubmit={addEvent} className="space-y-3">
            <Field label="Title">
              <input className={inputCls} value={title} onChange={(e) => setTitle(e.target.value)} required />
            </Field>
            <Field label="Date">
              <input className={inputCls} type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
            </Field>
            <Field label="Category">
              <select className={selectCls} value={type} onChange={(e) => setType(e.target.value as CalendarEvent['type'])}>
                <option>Term dates</option>
                <option>Examination</option>
                <option>Holiday</option>
                <option>Meeting</option>
                <option>Sports</option>
                <option>Other</option>
              </select>
            </Field>
            <Field label="Details">
              <textarea className={textareaCls} rows={2} value={details} onChange={(e) => setDetails(e.target.value)} />
            </Field>
            <Button type="submit" className="w-full">Add Event</Button>
          </form>
        </Panel>
        <Panel title="Scheduled Events" className="lg:col-span-2">
          <DataTable
            headers={['Date', 'Event', 'Category', 'Details']}
            rows={school.calendar
              .slice()
              .sort((a, b) => a.date.localeCompare(b.date))
              .map((ev) => [ev.date, ev.title, ev.type, ev.details || '—'])}
            emptyText="No calendar events scheduled yet."
          />
        </Panel>
      </div>
    </div>
  );
}

export function PromotionModule({
  school,
  session,
  onUpdate,
}: {
  school: SchoolData;
  session: SessionIdentity;
  onUpdate: (next: SchoolData) => void;
}) {
  const { toast, confirm } = useUI();
  const classes = Object.keys(school.classes);
  const [fromCls, setFromCls] = useState(classes[0] || '');
  const [toCls, setToCls] = useState(classes[1] || classes[0] || '');

  async function promote() {
    if (!fromCls || !toCls || fromCls === toCls) {
      toast('Select two different classes.', 'error');
      return;
    }
    const src = school.classes[fromCls];
    const dst = school.classes[toCls];
    const count = Object.keys(src.students).length;
    const ok = await confirm({
      title: `Promote ${count} learner(s)?`,
      description: `Moves learners from ${fromCls} to ${toCls}. Historical marks are preserved.`,
      confirmLabel: 'Promote Class',
    });
    if (!ok) return;
    const moved = { ...dst.students };
    Object.entries(src.students).forEach(([adm, st]) => {
      if (!moved[adm]) moved[adm] = { ...st, className: toCls };
    });
    const next: SchoolData = {
      ...school,
      classes: {
        ...school.classes,
        [fromCls]: { ...src, students: {} },
        [toCls]: { ...dst, students: moved },
      },
      promotions: [
        ...school.promotions,
        { id: uid('prm'), from: fromCls, to: toCls, count, by: session.email, at: new Date().toISOString() },
      ],
    };
    onUpdate(appendAudit(next, session, 'Promoted class', `${fromCls} -> ${toCls} (${count})`));
    toast(`Moved ${count} learner(s) to ${toCls}.`, 'success');
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Class Promotion" description="Move learners cleanly into the next grade or form stream." />
      <Panel title="Promote Learners">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:items-end">
          <Field label="From Class">
            <select className={selectCls} value={fromCls} onChange={(e) => setFromCls(e.target.value)}>
              {classes.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </Field>
          <Field label="To Class">
            <select className={selectCls} value={toCls} onChange={(e) => setToCls(e.target.value)}>
              {classes.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </Field>
          <Button onClick={promote}>Promote All Learners</Button>
        </div>
      </Panel>
      <Panel title="Promotion History">
        <DataTable
          headers={['Date', 'From', 'To', 'Learners', 'By']}
          numericCols={[3]}
          rows={school.promotions.slice().reverse().map((p) => [new Date(p.at).toLocaleString(), p.from, p.to, p.count, p.by])}
          emptyText="No promotions recorded yet."
        />
      </Panel>
    </div>
  );
}

export function TransfersModule({
  school,
  session,
  onUpdate,
}: {
  school: SchoolData;
  session: SessionIdentity;
  onUpdate: (next: SchoolData) => void;
}) {
  const { toast, confirm } = useUI();
  const students = getAccessibleStudents(school, session);
  const [adm, setAdm] = useState(students[0]?.adm || '');
  const [destination, setDestination] = useState('');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [reason, setReason] = useState('');

  async function recordTransfer(e: React.FormEvent) {
    e.preventDefault();
    const st = students.find((s) => s.adm === adm);
    if (!st || !destination.trim()) return;
    const ok = await confirm({
      title: `Transfer ${st.name}?`,
      description: `Removes ${st.name} from ${st.className} and logs transfer to ${destination}.`,
      confirmLabel: 'Confirm Transfer',
      danger: true,
    });
    if (!ok) return;
    const cls = school.classes[st.className];
    const updatedStudents = { ...cls.students };
    delete updatedStudents[st.adm];
    const next: SchoolData = {
      ...school,
      classes: { ...school.classes, [st.className]: { ...cls, students: updatedStudents } },
      transfers: [
        ...school.transfers,
        {
          id: uid('trf'),
          adm: st.adm,
          name: st.name,
          from: st.className,
          destination: destination.trim(),
          date,
          reason: reason.trim(),
          status: 'Transferred out',
          at: new Date().toISOString(),
        },
      ],
    };
    onUpdate(appendAudit(next, session, 'Transferred learner', `${st.adm} -> ${destination}`));
    setDestination('');
    setReason('');
    toast('Transfer recorded.', 'success');
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Learner Transfers" description="Record outgoing learner transfers while keeping an archive log." />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Panel title="Record Transfer">
          <form onSubmit={recordTransfer} className="space-y-3">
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
            <Field label="Destination School">
              <input className={inputCls} value={destination} onChange={(e) => setDestination(e.target.value)} required />
            </Field>
            <Field label="Effective Date">
              <input className={inputCls} type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
            </Field>
            <Field label="Notes">
              <textarea className={textareaCls} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
            </Field>
            <Button type="submit" className="w-full">Record Transfer</Button>
          </form>
        </Panel>
        <Panel title="Transfer Register" className="lg:col-span-2">
          <DataTable
            headers={['ADM', 'Learner', 'From', 'Destination', 'Date', 'Status']}
            rows={school.transfers.slice().reverse().map((t) => [t.adm, t.name, t.from, t.destination, t.date, t.status])}
            emptyText="No transfers recorded yet."
          />
        </Panel>
      </div>
    </div>
  );
}

export function CertificatesModule({ school, session }: { school: SchoolData; session: SessionIdentity }) {
  const { openPrint } = useUI();
  const students = getAccessibleStudents(school, session);
  const [adm, setAdm] = useState(students[0]?.adm || '');
  const [title, setTitle] = useState('Certificate of Achievement');
  const [reason, setReason] = useState('In recognition of outstanding academic progress and leadership.');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));

  function handlePrint() {
    const st = students.find((s) => s.adm === adm) || students[0];
    if (!st) return;
    openPrint(
      `${title} — ${st.name}`,
      <CertificateDocument
        school={school}
        studentName={st.name}
        adm={st.adm}
        className={st.className}
        title={title}
        reason={reason}
        date={date}
      />,
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Printable Certificates" description="Generate school-branded certificates ready for printing or PDF export." />
      <Panel title="Certificate Details">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Learner">
            <select className={selectCls} value={adm} onChange={(e) => setAdm(e.target.value)}>
              {students.map((st) => (
                <option key={st.adm} value={st.adm}>
                  {st.name} ({st.adm}) — {st.className}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Certificate Title">
            <input className={inputCls} value={title} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <Field label="Date">
            <input className={inputCls} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="Achievement / Citation">
            <input className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
        </div>
        <div className="mt-4">
          <Button onClick={handlePrint} disabled={students.length === 0}>
            <Printer className="h-4 w-4" />
            Preview &amp; Print Certificate
          </Button>
        </div>
      </Panel>
    </div>
  );
}

export function GradingSettingsModule({
  school,
  session,
  onUpdate,
}: {
  school: SchoolData;
  session: SessionIdentity;
  onUpdate: (next: SchoolData) => void;
}) {
  const { toast } = useUI();
  const classes = Object.keys(school.classes);
  const [cls, setCls] = useState(classes[0] || '');
  const [sys, setSys] = useState<CurriculumSystem>(school.classes[classes[0]]?.system || 'CBC');

  const base = school.gradingScale || { EE: 73, ME: 48, AE: 24, BE: 0 };
  const [ee, setEe] = useState(base.EE);
  const [me, setMe] = useState(base.ME);
  const [ae, setAe] = useState(base.AE);
  const [be, setBe] = useState(base.BE);

  function applyClassSystem() {
    if (!cls || !school.classes[cls]) return;
    const next: SchoolData = {
      ...school,
      classes: { ...school.classes, [cls]: { ...school.classes[cls], system: sys } },
    };
    onUpdate(appendAudit(next, session, 'Changed grading system', `${cls} -> ${sys}`));
    toast(`Updated ${cls} to ${systemLabel(sys)}.`, 'success');
  }

  function saveScale() {
    if (!(ee > me && me > ae && ae >= be && be >= 0 && ee <= 100)) {
      toast('Thresholds must satisfy: 100 >= EE > ME > AE >= BE >= 0.', 'error');
      return;
    }
    const next = { ...school, gradingScale: { EE: ee, ME: me, AE: ae, BE: be } };
    onUpdate(appendAudit(next, session, 'Updated grading thresholds', `${ee}/${me}/${ae}/${be}`));
    toast('Custom CBC thresholds saved.', 'success');
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Grading Settings" description="Configure per-class curriculum systems and CBC achievement thresholds." />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Panel title="Per-Class Curriculum">
          <div className="space-y-3">
            <Field label="Class">
              <select className={selectCls} value={cls} onChange={(e) => setCls(e.target.value)}>
                {classes.map((c) => (
                  <option key={c} value={c}>
                    {c} — {systemLabel(school.classes[c].system)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Curriculum Framework">
              <select className={selectCls} value={sys} onChange={(e) => setSys(e.target.value as CurriculumSystem)}>
                <option value="CBC">CBC / CBE (EE1–BE2)</option>
                <option value="844">8-4-4 (A–E)</option>
              </select>
            </Field>
            <Button onClick={applyClassSystem} disabled={!cls}>Apply to Selected Class</Button>
          </div>
        </Panel>
        <Panel title="Custom CBC Thresholds (%)">
          <div className="grid grid-cols-2 gap-3">
            <Field label="EE Minimum"><input className={`${inputCls} font-mono`} type="number" value={ee} onChange={(e) => setEe(Number(e.target.value))} /></Field>
            <Field label="ME Minimum"><input className={`${inputCls} font-mono`} type="number" value={me} onChange={(e) => setMe(Number(e.target.value))} /></Field>
            <Field label="AE Minimum"><input className={`${inputCls} font-mono`} type="number" value={ae} onChange={(e) => setAe(Number(e.target.value))} /></Field>
            <Field label="BE Minimum"><input className={`${inputCls} font-mono`} type="number" value={be} onChange={(e) => setBe(Number(e.target.value))} /></Field>
          </div>
          <div className="mt-4 flex gap-2">
            <Button onClick={saveScale}>Save Thresholds</Button>
            <Button
              variant="secondary"
              onClick={() => {
                setEe(73);
                setMe(48);
                setAe(24);
                setBe(0);
                onUpdate({ ...school, gradingScale: null });
                toast('Restored default CBC thresholds.', 'info');
              }}
            >
              Reset Defaults
            </Button>
          </div>
        </Panel>
      </div>
    </div>
  );
}

export function AuditLogModule({ school }: { school: SchoolData }) {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Security & Audit Log"
        description="Recent workspace actions saved for this school."
        actions={
          <Button
            variant="secondary"
            onClick={() =>
              downloadCsv(`${school.code}_Audit_Log.csv`, [
                ['Time', 'User', 'Role', 'Action', 'Details'],
                ...school.auditLogs.map((l) => [l.at, l.user, l.role, l.action, l.detail]),
              ])
            }
          >
            <Download className="h-4 w-4" />
            Export CSV
          </Button>
        }
      />
      <Panel>
        <DataTable
          headers={['Time', 'User', 'Role', 'Action', 'Details']}
          rows={school.auditLogs.slice(-200).reverse().map((l) => [
            new Date(l.at).toLocaleString(),
            l.user,
            l.role,
            l.action,
            l.detail || '—',
          ])}
          emptyText="No audit entries logged yet."
        />
      </Panel>
    </div>
  );
}

export function DataAssistantModule({ school, session }: { school: SchoolData; session: SessionIdentity }) {
  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState<Array<{ role: 'bot' | 'user'; text: string }>>([
    {
      role: 'bot',
      text: 'Ask about enrolment, class means, subject averages, attendance today, fees collected, or learners below 40%. All answers run locally on your saved records.',
    },
  ]);

  function answerQuery(raw: string): string {
    const q = raw.toLowerCase().trim();
    const students = getAccessibleStudents(school, session);
    const marks = collectMarks(school);

    if (/enrol|how many|total.*learner|student count/.test(q)) {
      return `There are ${students.length} learner(s) across ${Object.keys(school.classes).length} class stream(s).`;
    }
    if (/highest.*class|best.*class|top.*class/.test(q)) {
      const ranked = Object.keys(school.classes)
        .map((c) => ({ c, m: avg(marks.filter((x) => x.cn === c).map((x) => x.pct)) }))
        .sort((a, b) => b.m - a.m);
      return ranked.length && marks.length
        ? `${ranked[0].c} currently leads with a recorded class mean of ${ranked[0].m}%.`
        : 'Not enough recorded marks yet to rank classes.';
    }
    if (/subject/.test(q)) {
      const map: Record<string, number[]> = {};
      marks.forEach((m) => {
        if (!map[m.sub]) map[m.sub] = [];
        map[m.sub].push(m.pct);
      });
      const ranked = Object.entries(map)
        .map(([s, v]) => `${s}: ${avg(v)}%`)
        .join(', ');
      return ranked ? `Subject means: ${ranked}.` : 'No subject marks have been entered yet.';
    }
    if (/fee|payment|collected/.test(q)) {
      const total = school.fees.payments.reduce((a, p) => a + p.amount, 0);
      return `Recorded fee payments total KSh ${total.toLocaleString('en-KE')} across ${school.fees.payments.length} receipt(s).`;
    }
    if (/attendance/.test(q)) {
      const today = new Date().toISOString().slice(0, 10);
      const list = school.attendance.filter((a) => a.date === today);
      const present = list.filter((a) => a.status === 'Present' || a.status === 'Late').length;
      return `Today has ${list.length} attendance record(s), with ${present} marked Present or Late.`;
    }
    if (/support|below|risk|help/.test(q)) {
      const list = students
        .map((st) => ({ st, m: avg(marks.filter((x) => x.adm === st.adm).map((x) => x.pct)), n: marks.filter((x) => x.adm === st.adm).length }))
        .filter((x) => x.n > 0 && x.m < 40);
      return list.length
        ? `${list.length} learner(s) have a mean below 40%: ${list.slice(0, 6).map((x) => `${x.st.name} (${x.m}%)`).join(', ')}.`
        : 'No learners currently fall below the 40% review threshold.';
    }
    if (/mean|average/.test(q)) {
      return marks.length
        ? `Overall school mean across ${marks.length} mark entries is ${avg(marks.map((m) => m.pct))}%.`
        : 'No marks recorded yet.';
    }
    return 'Try asking: "How many learners?", "Which class is highest?", "Subject averages", "Fees collected", or "Attendance today".';
  }

  function handleAsk(e: React.FormEvent) {
    e.preventDefault();
    if (!question.trim()) return;
    const text = question.trim();
    const reply = answerQuery(text);
    setMessages((prev) => [...prev, { role: 'user', text }, { role: 'bot', text: reply }]);
    setQuestion('');
  }

  function speak(text: string) {
    try {
      if (!('speechSynthesis' in window)) return;
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'en-KE';
      window.speechSynthesis.speak(u);
    } catch {
      // Ignore speech errors
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader title="School Data Assistant" description="Fast offline Q&A over your school's recorded data." />
      <Panel>
        <div className="mb-4 max-h-96 space-y-3 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-4">
          {messages.map((m, i) => (
            <div
              key={i}
              className={`max-w-[85%] rounded-lg px-3.5 py-2.5 text-sm leading-relaxed ${
                m.role === 'user'
                  ? 'ml-auto bg-[#0F627A] text-white'
                  : 'border border-slate-200 bg-white text-slate-800'
              }`}
            >
              <p>{m.text}</p>
              {m.role === 'bot' && (
                <button
                  type="button"
                  onClick={() => speak(m.text)}
                  className="mt-1.5 inline-flex items-center gap-1 text-xs text-[#0F627A] hover:underline"
                >
                  <Volume2 className="h-3 w-3" />
                  Read aloud
                </button>
              )}
            </div>
          ))}
        </div>
        <form onSubmit={handleAsk} className="flex flex-col gap-2 sm:flex-row">
          <input
            className={`${inputCls} flex-1`}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask about enrolment, marks, subjects, attendance, or fees..."
          />
          <Button type="submit">
            <Send className="h-4 w-4" />
            Ask
          </Button>
        </form>
      </Panel>
    </div>
  );
}

export function NetworkModule() {
  const schools = Object.values(loadSchools());
  const rows = schools.map((s) => {
    const marks = collectMarks(s);
    const learners = Object.values(s.classes).reduce((sum, c) => sum + Object.keys(c.students).length, 0);
    return [s.code, s.name, learners, Object.keys(s.classes).length, `${avg(marks.map((m) => m.pct))}%`];
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Multi-School Comparison"
        description="Compare schools registered in this browser workspace."
        actions={
          <Button
            variant="secondary"
            onClick={() =>
              downloadCsv('Kirwa_School_Comparison.csv', [
                ['Code', 'School', 'Learners', 'Classes', 'Mean %'],
                ...rows,
              ])
            }
          >
            <Download className="h-4 w-4" />
            Export CSV
          </Button>
        }
      />
      <Panel>
        <DataTable
          headers={['School Code', 'School Name', 'Learners', 'Classes', 'Mean %']}
          numericCols={[2, 3, 4]}
          rows={rows}
        />
      </Panel>
    </div>
  );
}

export function BackupModule({
  school,
  session,
  onUpdate,
}: {
  school: SchoolData;
  session: SessionIdentity;
  onUpdate: (next: SchoolData) => void;
}) {
  const { toast, confirm } = useUI();

  function handleRestore(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as Partial<SchoolData>;
        if (!parsed?.classes || !parsed?.code) {
          toast('That file is not a valid Kirwa Analytics backup.', 'error');
          return;
        }
        if (parsed.code.toUpperCase() !== school.code.toUpperCase()) {
          toast(`Backup code "${parsed.code}" does not match current school "${school.code}".`, 'error');
          return;
        }
        const ok = await confirm({
          title: 'Restore backup?',
          description: 'Replaces current school classes, marks, fees, and records. Existing login passwords stay intact.',
          confirmLabel: 'Restore Backup',
          danger: true,
        });
        if (!ok) return;
        const restored = normalizeSchool(
          {
            ...parsed,
            hoe: school.hoe,
            staff: school.staff.map((st) => ({ ...st })),
            parents: school.parents.map((p) => ({ ...p })),
          },
          school.code,
        );
        onUpdate(appendAudit(restored, session, 'Restored backup', file.name));
        toast('Backup restored.', 'success');
      } catch {
        toast('Could not parse JSON backup file.', 'error');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Backup & Restore" description="Download clean JSON backups (passwords and hashes excluded) or restore saved school records." />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Panel title="Export Backup" subtitle="Recommended before every term end or device switch">
          <p className="mb-4 text-xs leading-relaxed text-slate-600">
            Creates a portable JSON file of all classes, learners, marks, exams, fees, attendance,
            timetables, and schemes of work. Sensitive passwords, PINs, and hashes are stripped automatically.
          </p>
          <Button
            onClick={() => {
              downloadSchoolBackup(school);
              toast('Backup downloaded.', 'success');
            }}
          >
            <Download className="h-4 w-4" />
            Download School Backup (JSON)
          </Button>
        </Panel>
        <Panel title="Restore Backup" subtitle="Replaces records for the current school only">
          <p className="mb-4 text-xs leading-relaxed text-slate-600">
            Upload a previously downloaded JSON backup matching school code{' '}
            <strong className="font-mono">{school.code}</strong>. Existing sign-in credentials are preserved.
          </p>
          <label className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-[#0F1F33] hover:bg-slate-50">
            <Upload className="h-4 w-4" />
            Choose JSON Backup
            <input type="file" accept="application/json,.json" onChange={handleRestore} className="hidden" />
          </label>
        </Panel>
      </div>
    </div>
  );
}

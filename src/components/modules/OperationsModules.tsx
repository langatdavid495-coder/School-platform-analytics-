import React, { useMemo, useState } from 'react';
import { Printer } from 'lucide-react';
import { appendAudit, canManageSchool, getAccessibleClasses, getAccessibleStudents, uid } from '../../lib/storage';
import { SchoolData, SessionIdentity, TERMS } from '../../types/kirwa';
import { FeeReceiptDocument, PayslipDocument } from '../PrintDocuments';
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

export function FeesModule({
  school,
  session,
  onUpdate,
}: {
  school: SchoolData;
  session: SessionIdentity;
  onUpdate: (next: SchoolData) => void;
}) {
  const { toast, openPrint } = useUI();
  const canEdit = canManageSchool(session.role) || session.role === 'BURSAR';
  const students = useMemo(() => getAccessibleStudents(school, session), [school, session]);
  const classNames = Object.keys(school.classes);

  const [fsClass, setFsClass] = useState(classNames[0] || '');
  const [fsTerm, setFsTerm] = useState<string>(school.profile.term || TERMS[0]);
  const [fsAmount, setFsAmount] = useState('');

  const [search, setSearch] = useState('');
  const [payAdm, setPayAdm] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<'M-PESA' | 'Cash' | 'Bank'>('M-PESA');
  const [payRef, setPayRef] = useState('');

  const [mpesaEndpoint, setMpesaEndpoint] = useState(school.fees.mpesaEndpoint || '');
  const [mpesaPhone, setMpesaPhone] = useState('');
  const [mpesaAmount, setMpesaAmount] = useState('');
  const [mpesaAccount, setMpesaAccount] = useState('');
  const [mpesaStatus, setMpesaStatus] = useState('');

  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return students.slice(0, 10);
    return students.filter((s) =>
      `${s.adm} ${s.name} ${s.className}`.toLowerCase().includes(q),
    );
  }, [search, students]);

  const payments = school.fees.payments.filter((p) => {
    if (session.role === 'PARENT') return p.adm === session.childAdm;
    if (session.role === 'LEARNER') return p.adm === session.learnerAdm;
    return true;
  });

  function saveStructure(e: React.FormEvent) {
    e.preventDefault();
    const amount = Number(fsAmount);
    if (!fsClass || !Number.isFinite(amount) || amount < 0) {
      toast('Select a class and valid amount.', 'error');
      return;
    }
    const next: SchoolData = {
      ...school,
      fees: {
        ...school.fees,
        structures: [
          ...school.fees.structures,
          { id: uid('fs'), className: fsClass, term: fsTerm, amount },
        ],
      },
    };
    onUpdate(appendAudit(next, session, 'Added fee structure', `${fsClass} · KSh ${amount}`));
    setFsAmount('');
    toast('Fee structure saved.', 'success');
  }

  function recordPayment(e: React.FormEvent) {
    e.preventDefault();
    const target = students.find((s) => s.adm === payAdm);
    const amount = Number(payAmount);
    if (!target || !Number.isFinite(amount) || amount <= 0) {
      toast('Select a learner and enter a valid payment amount.', 'error');
      return;
    }
    const payment = {
      id: uid('pay'),
      adm: target.adm,
      name: target.name,
      className: target.className,
      amount,
      method: payMethod,
      ref: payRef.trim() || `RCPT-${Date.now().toString().slice(-6)}`,
      date: new Date().toLocaleString(),
    };
    const next: SchoolData = {
      ...school,
      fees: { ...school.fees, payments: [...school.fees.payments, payment] },
    };
    onUpdate(appendAudit(next, session, 'Recorded fee payment', `${target.adm} · KSh ${amount}`));
    setPayAmount('');
    setPayRef('');
    toast('Payment recorded.', 'success');
    openPrint('Official Fee Receipt', <FeeReceiptDocument school={next} payment={payment} />);
  }

  function saveEndpoint() {
    if (!/^https:\/\/.+/i.test(mpesaEndpoint.trim())) {
      toast('Endpoint must start with https://', 'error');
      return;
    }
    onUpdate({
      ...school,
      fees: { ...school.fees, mpesaEndpoint: mpesaEndpoint.trim() },
    });
    toast('HTTPS payment endpoint saved.', 'success');
  }

  async function requestMpesa() {
    const endpoint = school.fees.mpesaEndpoint;
    if (!endpoint) {
      toast('Configure the HTTPS payment endpoint first.', 'error');
      return;
    }
    const amount = Number(mpesaAmount);
    if (!/^(\+?254|0)7\d{8}$/.test(mpesaPhone.trim()) || !Number.isInteger(amount) || amount < 1 || !mpesaAccount.trim()) {
      toast('Enter a valid Kenyan phone number, whole amount, and ADM reference.', 'error');
      return;
    }
    setMpesaStatus('Contacting payment server...');
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: mpesaPhone.trim(),
          amount,
          accountReference: mpesaAccount.trim(),
          description: 'School fees payment',
          schoolCode: school.code,
        }),
      });
      const data = await res.json().catch(() => ({}));
      setMpesaStatus(
        data.message ||
          (res.ok ? 'STK push accepted. Complete payment on your phone.' : 'Payment server rejected the request.'),
      );
    } catch {
      setMpesaStatus('Could not reach the payment server. Check the HTTPS endpoint and connection.');
    }
  }

  const balances = students.map((st) => {
    const due = school.fees.structures
      .filter((f) => f.className === st.className)
      .reduce((a, f) => a + f.amount, 0);
    const paid = school.fees.payments
      .filter((p) => p.adm === st.adm)
      .reduce((a, p) => a + p.amount, 0);
    return [st.name, st.adm, st.className, due.toLocaleString('en-KE'), paid.toLocaleString('en-KE'), Math.max(0, due - paid).toLocaleString('en-KE')];
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Fees Management"
        description="Configure fee structures, record payments with printable receipts, and review balances."
      />

      {canEdit && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Panel title="Add Fee Structure">
            <form onSubmit={saveStructure} className="space-y-3.5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="Class">
                  <select className={selectCls} value={fsClass} onChange={(e) => setFsClass(e.target.value)}>
                    {classNames.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Term">
                  <select className={selectCls} value={fsTerm} onChange={(e) => setFsTerm(e.target.value)}>
                    {TERMS.map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </select>
                </Field>
              </div>
              <Field label="Required Amount (KSh)">
                <input
                  className={`${inputCls} font-mono`}
                  type="number"
                  min={0}
                  value={fsAmount}
                  onChange={(e) => setFsAmount(e.target.value)}
                  required
                />
              </Field>
              <Button type="submit">Save Fee Structure</Button>
            </form>
          </Panel>

          <Panel title="Record Payment & Receipt">
            <form onSubmit={recordPayment} className="space-y-3.5">
              <Field label="Search Learner (ADM or Name)">
                <input
                  className={inputCls}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Type name or admission number"
                />
              </Field>
              <Field label="Select Learner">
                <select className={selectCls} value={payAdm} onChange={(e) => setPayAdm(e.target.value)} required>
                  <option value="">Choose learner</option>
                  {matches.map((st) => (
                    <option key={st.adm} value={st.adm}>
                      {st.name} ({st.adm}) — {st.className}
                    </option>
                  ))}
                </select>
              </Field>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Field label="Amount (KSh)">
                  <input
                    className={`${inputCls} font-mono`}
                    type="number"
                    min={1}
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    required
                  />
                </Field>
                <Field label="Method">
                  <select
                    className={selectCls}
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value as 'M-PESA' | 'Cash' | 'Bank')}
                  >
                    <option>M-PESA</option>
                    <option>Cash</option>
                    <option>Bank</option>
                  </select>
                </Field>
                <Field label="Receipt Ref">
                  <input
                    className={`${inputCls} font-mono`}
                    value={payRef}
                    onChange={(e) => setPayRef(e.target.value)}
                    placeholder="Optional"
                  />
                </Field>
              </div>
              <Button type="submit" variant="success">
                Record Payment &amp; Print Receipt
              </Button>
            </form>
          </Panel>
        </div>
      )}

      <Panel title="Fee Balances" subtitle="Calculated from saved structures and recorded payments">
        <DataTable
          headers={['Learner', 'ADM', 'Class', 'Required (KSh)', 'Paid (KSh)', 'Balance (KSh)']}
          numericCols={[3, 4, 5]}
          rows={balances}
          emptyText="No learners available."
        />
      </Panel>

      <Panel title="Recent Payments">
        <DataTable
          headers={['Learner', 'ADM', 'Amount (KSh)', 'Method', 'Ref', 'Receipt']}
          numericCols={[2]}
          rows={payments
            .slice(-30)
            .reverse()
            .map((p) => [
              p.name,
              p.adm,
              p.amount.toLocaleString('en-KE'),
              p.method,
              p.ref,
              <Button
                key={p.id}
                variant="ghost"
                size="sm"
                onClick={() =>
                  openPrint('Official Fee Receipt', <FeeReceiptDocument school={school} payment={p} />)
                }
              >
                <Printer className="h-3.5 w-3.5" />
                Print
              </Button>,
            ])}
          emptyText="No fee payments recorded yet."
        />
      </Panel>

      <Panel
        title="M-PESA STK Push Integration"
        subtitle="Connects only to your school's HTTPS backend endpoint. Never store Daraja secrets in the browser."
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 lg:items-end">
          {canEdit && (
            <div className="sm:col-span-2 lg:col-span-4 flex flex-col gap-2 sm:flex-row sm:items-end">
              <div className="flex-1">
                <Field label="HTTPS Payment Server Endpoint">
                  <input
                    className={inputCls}
                    type="url"
                    value={mpesaEndpoint}
                    onChange={(e) => setMpesaEndpoint(e.target.value)}
                    placeholder="https://your-domain.co.ke/api/mpesa/stkpush"
                  />
                </Field>
              </div>
              <Button variant="secondary" onClick={saveEndpoint}>
                Save Endpoint
              </Button>
            </div>
          )}
          <Field label="Phone Number">
            <input
              className={`${inputCls} font-mono`}
              value={mpesaPhone}
              onChange={(e) => setMpesaPhone(e.target.value)}
              placeholder="07XXXXXXXX"
            />
          </Field>
          <Field label="Amount (KSh)">
            <input
              className={`${inputCls} font-mono`}
              type="number"
              min={1}
              value={mpesaAmount}
              onChange={(e) => setMpesaAmount(e.target.value)}
            />
          </Field>
          <Field label="ADM / Account Ref">
            <input
              className={inputCls}
              value={mpesaAccount}
              onChange={(e) => setMpesaAccount(e.target.value)}
            />
          </Field>
          <Button onClick={requestMpesa}>Send STK Prompt</Button>
        </div>
        {mpesaStatus && <p className="mt-3 text-xs text-slate-600">{mpesaStatus}</p>}
      </Panel>
    </div>
  );
}

export function AttendanceModule({
  school,
  session,
  onUpdate,
}: {
  school: SchoolData;
  session: SessionIdentity;
  onUpdate: (next: SchoolData) => void;
}) {
  const { toast } = useUI();
  const canMark = !['LEARNER', 'PARENT'].includes(session.role);
  const classes = getAccessibleClasses(school, session);
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [cls, setCls] = useState(classes[0] || '');
  const [statuses, setStatuses] = useState<Record<string, 'Present' | 'Absent' | 'Late'>>({});

  const activeClass = school.classes[cls] ? cls : classes[0] || '';
  const learners = activeClass ? Object.values(school.classes[activeClass]?.students || {}) : [];

  function saveDaily() {
    if (!activeClass || learners.length === 0) return;
    const records = learners.map((st) => ({
      id: uid('att'),
      date,
      adm: st.adm,
      name: st.name,
      className: activeClass,
      status: statuses[st.adm] || 'Present',
    }));
    const next = {
      ...school,
      attendance: [...school.attendance, ...records],
    };
    onUpdate(appendAudit(next, session, 'Recorded attendance', `${activeClass} · ${date}`));
    toast(`Saved attendance for ${learners.length} learner(s).`, 'success');
  }

  const visible = school.attendance.filter((a) => {
    if (session.role === 'PARENT') return a.adm === session.childAdm;
    if (session.role === 'LEARNER') return a.adm === session.learnerAdm;
    return true;
  });

  const summaryMap: Record<string, { name: string; adm: string; present: number; total: number }> = {};
  visible.forEach((a) => {
    if (!summaryMap[a.adm]) summaryMap[a.adm] = { name: a.name, adm: a.adm, present: 0, total: 0 };
    summaryMap[a.adm].total += 1;
    if (a.status === 'Present' || a.status === 'Late') summaryMap[a.adm].present += 1;
  });

  return (
    <div className="space-y-6">
      <PageHeader title="Attendance" description="Mark daily class registers and track learner attendance rates." />

      {canMark && activeClass && (
        <Panel
          title="Daily Register"
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
              />
              <select
                value={activeClass}
                onChange={(e) => setCls(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
              >
                {classes.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
              <Button variant="success" size="sm" onClick={saveDaily}>
                Save Attendance
              </Button>
            </div>
          }
        >
          <DataTable
            headers={['ADM', 'Learner Name', 'Status']}
            rows={learners.map((st) => [
              st.adm,
              st.name,
              <select
                key={st.adm}
                value={statuses[st.adm] || 'Present'}
                onChange={(e) =>
                  setStatuses((prev) => ({
                    ...prev,
                    [st.adm]: e.target.value as 'Present' | 'Absent' | 'Late',
                  }))
                }
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              >
                <option>Present</option>
                <option>Absent</option>
                <option>Late</option>
              </select>,
            ])}
            emptyText="No learners in this class."
          />
        </Panel>
      )}

      <Panel title="Attendance Summary">
        <DataTable
          headers={['Learner', 'ADM', 'Days Recorded', 'Attendance %']}
          numericCols={[2, 3]}
          rows={Object.values(summaryMap).map((x) => [
            x.name,
            x.adm,
            x.total,
            `${Math.round((x.present / x.total) * 100)}%`,
          ])}
          emptyText="No attendance records saved yet."
        />
      </Panel>
    </div>
  );
}

export function PayrollModule({
  school,
  session,
  onUpdate,
}: {
  school: SchoolData;
  session: SessionIdentity;
  onUpdate: (next: SchoolData) => void;
}) {
  const { toast, openPrint } = useUI();
  const staffList = [
    { name: school.hoe.name, email: school.hoe.email },
    ...school.staff.filter((s) => s.status === 'APPROVED').map((s) => ({ name: s.name, email: s.email })),
  ];
  const [staffEmail, setStaffEmail] = useState(staffList[0]?.email || '');
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [gross, setGross] = useState('');
  const [deductions, setDeductions] = useState('0');

  function handleGenerate(e: React.FormEvent) {
    e.preventDefault();
    const person = staffList.find((s) => s.email === staffEmail);
    const g = Number(gross);
    const d = Number(deductions);
    if (!person || !Number.isFinite(g) || g < 0 || !Number.isFinite(d) || d < 0 || d > g) {
      toast('Enter valid gross salary and deductions.', 'error');
      return;
    }
    const record = {
      id: uid('payr'),
      staffName: person.name,
      staffEmail: person.email,
      month,
      gross: g,
      deductions: d,
      net: g - d,
      createdAt: new Date().toISOString(),
    };
    const next = { ...school, payroll: [...school.payroll, record] };
    onUpdate(appendAudit(next, session, 'Generated payslip', `${person.name} · ${month}`));
    setGross('');
    toast('Payslip generated.', 'success');
    openPrint('Staff Payslip', <PayslipDocument school={next} record={record} />);
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Staff Payroll" description="Generate monthly staff payslips and track payroll history." />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Panel title="Generate Payslip">
          <form onSubmit={handleGenerate} className="space-y-3.5">
            <Field label="Staff Member">
              <select className={selectCls} value={staffEmail} onChange={(e) => setStaffEmail(e.target.value)}>
                {staffList.map((s) => (
                  <option key={s.email} value={s.email}>
                    {s.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Month">
              <input className={inputCls} type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
            </Field>
            <Field label="Gross Salary (KSh)">
              <input className={`${inputCls} font-mono`} type="number" min={0} value={gross} onChange={(e) => setGross(e.target.value)} required />
            </Field>
            <Field label="Deductions (KSh)">
              <input className={`${inputCls} font-mono`} type="number" min={0} value={deductions} onChange={(e) => setDeductions(e.target.value)} />
            </Field>
            <Button type="submit" className="w-full">Generate Payslip</Button>
          </form>
        </Panel>
        <Panel title="Payroll History" className="lg:col-span-2">
          <DataTable
            headers={['Staff', 'Month', 'Gross', 'Deductions', 'Net Pay', 'Print']}
            numericCols={[2, 3, 4]}
            rows={school.payroll
              .slice()
              .reverse()
              .map((p) => [
                p.staffName,
                p.month,
                p.gross.toLocaleString('en-KE'),
                p.deductions.toLocaleString('en-KE'),
                p.net.toLocaleString('en-KE'),
                <Button
                  key={p.id}
                  variant="ghost"
                  size="sm"
                  onClick={() => openPrint('Staff Payslip', <PayslipDocument school={school} record={p} />)}
                >
                  <Printer className="h-3.5 w-3.5" />
                </Button>,
              ])}
            emptyText="No payslips generated yet."
          />
        </Panel>
      </div>
    </div>
  );
}

export function DisciplineModule({
  school,
  session,
  onUpdate,
}: {
  school: SchoolData;
  session: SessionIdentity;
  onUpdate: (next: SchoolData) => void;
}) {
  const { toast } = useUI();
  const students = getAccessibleStudents(school, session);
  const [adm, setAdm] = useState(students[0]?.adm || '');
  const [offence, setOffence] = useState('');
  const [action, setAction] = useState('');

  function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    const st = students.find((x) => x.adm === adm);
    if (!st || !offence.trim()) {
      toast('Select a learner and describe the incident.', 'error');
      return;
    }
    const next: SchoolData = {
      ...school,
      discipline: [
        ...school.discipline,
        {
          id: uid('dis'),
          date: new Date().toLocaleDateString(),
          adm: st.adm,
          name: st.name,
          className: st.className,
          offence: offence.trim(),
          action: action.trim(),
        },
      ],
    };
    onUpdate(appendAudit(next, session, 'Recorded discipline case', st.adm));
    setOffence('');
    setAction('');
    toast('Case recorded.', 'success');
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Discipline Register" description="Document learner incidents and guidance actions taken." />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Panel title="Record Case">
          <form onSubmit={handleAdd} className="space-y-3.5">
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
            <Field label="Incident / Offence">
              <textarea className={textareaCls} rows={3} value={offence} onChange={(e) => setOffence(e.target.value)} required />
            </Field>
            <Field label="Guidance / Action Taken">
              <textarea className={textareaCls} rows={2} value={action} onChange={(e) => setAction(e.target.value)} />
            </Field>
            <Button type="submit" className="w-full">Save Case</Button>
          </form>
        </Panel>
        <Panel title="Case History" className="lg:col-span-2">
          <DataTable
            headers={['Date', 'Learner', 'ADM', 'Incident', 'Action']}
            rows={school.discipline.slice().reverse().map((d) => [d.date, d.name, d.adm, d.offence, d.action || '—'])}
            emptyText="No discipline records logged."
          />
        </Panel>
      </div>
    </div>
  );
}

export function LibraryModule({
  school,
  session,
  onUpdate,
}: {
  school: SchoolData;
  session: SessionIdentity;
  onUpdate: (next: SchoolData) => void;
}) {
  const { toast } = useUI();
  const canEdit = !['LEARNER', 'PARENT'].includes(session.role);
  const students = getAccessibleStudents(school, session);

  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [copies, setCopies] = useState(1);
  const [loanAdm, setLoanAdm] = useState(students[0]?.adm || '');
  const [loanBookId, setLoanBookId] = useState(school.books[0]?.id || '');

  function addBook(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || copies < 1) {
      toast('Enter book title and valid copy count.', 'error');
      return;
    }
    const next: SchoolData = {
      ...school,
      books: [
        ...school.books,
        { id: uid('bk'), title: title.trim(), author: author.trim(), copies, available: copies, loans: [] },
      ],
    };
    onUpdate(appendAudit(next, session, 'Added library book', title.trim()));
    setTitle('');
    setAuthor('');
    setCopies(1);
    toast('Book added to catalogue.', 'success');
  }

  function issueBook(e: React.FormEvent) {
    e.preventDefault();
    const book = school.books.find((b) => b.id === loanBookId);
    const st = students.find((s) => s.adm === loanAdm);
    if (!book || !st || book.available < 1) {
      toast('Select an available book and a learner.', 'error');
      return;
    }
    const next: SchoolData = {
      ...school,
      books: school.books.map((b) =>
        b.id === book.id
          ? {
              ...b,
              available: b.available - 1,
              loans: [
                ...b.loans,
                {
                  id: uid('ln'),
                  adm: st.adm,
                  name: st.name,
                  className: st.className,
                  date: new Date().toLocaleDateString(),
                  returned: false,
                },
              ],
            }
          : b,
      ),
    };
    onUpdate(appendAudit(next, session, 'Issued library book', `${book.title} -> ${st.adm}`));
    toast('Book issued.', 'success');
  }

  function returnBook(bookId: string, loanId: string) {
    const next: SchoolData = {
      ...school,
      books: school.books.map((b) =>
        b.id === bookId
          ? {
              ...b,
              available: Math.min(b.copies, b.available + 1),
              loans: b.loans.map((l) =>
                l.id === loanId ? { ...l, returned: true, returnedAt: new Date().toLocaleDateString() } : l,
              ),
            }
          : b,
      ),
    };
    onUpdate(appendAudit(next, session, 'Returned library book', bookId));
    toast('Book returned.', 'success');
  }

  const loanRows = school.books.flatMap((b) =>
    b.loans
      .filter((l) => {
        if (session.role === 'LEARNER') return l.adm === session.learnerAdm;
        if (session.role === 'PARENT') return l.adm === session.childAdm;
        return true;
      })
      .map((l) => [
        b.title,
        l.name,
        l.adm,
        l.returned ? 'Returned' : 'Borrowed',
        !l.returned && canEdit ? (
          <Button key={l.id} variant="secondary" size="sm" onClick={() => returnBook(b.id, l.id)}>
            Return
          </Button>
        ) : (
          '—'
        ),
      ]),
  );

  return (
    <div className="space-y-6">
      <PageHeader title="Library" description="Catalogue books, issue copies to learners, and record returns." />

      {canEdit && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Panel title="Add Book">
            <form onSubmit={addBook} className="space-y-3.5">
              <Field label="Title">
                <input className={inputCls} value={title} onChange={(e) => setTitle(e.target.value)} required />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Author">
                  <input className={inputCls} value={author} onChange={(e) => setAuthor(e.target.value)} />
                </Field>
                <Field label="Copies">
                  <input
                    className={`${inputCls} font-mono`}
                    type="number"
                    min={1}
                    value={copies}
                    onChange={(e) => setCopies(Number(e.target.value))}
                  />
                </Field>
              </div>
              <Button type="submit">Add to Catalogue</Button>
            </form>
          </Panel>

          <Panel title="Issue Book">
            <form onSubmit={issueBook} className="space-y-3.5">
              <Field label="Learner">
                <select className={selectCls} value={loanAdm} onChange={(e) => setLoanAdm(e.target.value)} required>
                  <option value="">Select learner</option>
                  {students.map((st) => (
                    <option key={st.adm} value={st.adm}>
                      {st.name} ({st.adm})
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Book">
                <select className={selectCls} value={loanBookId} onChange={(e) => setLoanBookId(e.target.value)} required>
                  <option value="">Select book</option>
                  {school.books.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.title} ({b.available} available)
                    </option>
                  ))}
                </select>
              </Field>
              <Button type="submit">Issue Copy</Button>
            </form>
          </Panel>
        </div>
      )}

      <Panel title="Borrowed Books">
        <DataTable
          headers={['Book', 'Learner', 'ADM', 'Status', 'Action']}
          rows={loanRows}
          emptyText="No active or past loans."
        />
      </Panel>

      <Panel title="Catalogue">
        <DataTable
          headers={['Title', 'Author', 'Total Copies', 'Available']}
          numericCols={[2, 3]}
          rows={school.books.map((b) => [b.title, b.author || '—', b.copies, b.available])}
          emptyText="No books added yet."
        />
      </Panel>
    </div>
  );
}

import React, { useMemo, useState } from 'react';
import { Check, Copy, Link2, RefreshCw, Share2 } from 'lucide-react';
import { hashSecret } from '../../lib/crypto';
import { ensureInvitesForExistingStaff } from '../../lib/firestoreStore';
import { appendAudit, canManageSchool, getAccessibleStudents, uid } from '../../lib/storage';
import {
  ROLE_LABELS,
  Role,
  STAFF_ASSIGNABLE_ROLES,
  SchoolData,
  SessionIdentity,
} from '../../types/kirwa';
import {
  Button,
  DataTable,
  Field,
  PageHeader,
  Panel,
  inputCls,
  selectCls,
  useUI,
} from '../UI';

export function StaffAccountsModule({
  school,
  session,
  schoolId,
  currentUserId,
  onUpdate,
}: {
  school: SchoolData;
  session: SessionIdentity;
  schoolId?: string | null;
  currentUserId?: string;
  onUpdate: (next: SchoolData) => void;
}) {
  const { toast } = useUI();
  const isManager = canManageSchool(session.role);
  const classNames = Object.keys(school.classes);
  const allStudents = getAccessibleStudents(school, session);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<Role>('TR');
  const [className, setClassName] = useState(classNames[0] || '');
  const [subject, setSubject] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [syncingInvites, setSyncingInvites] = useState(false);

  const inviteUrl = useMemo(() => {
    try {
      return `${window.location.origin}/?school=${encodeURIComponent(school.code)}`;
    } catch {
      return `/?school=${encodeURIComponent(school.code)}`;
    }
  }, [school.code]);

  const whatsappInviteHref = useMemo(() => {
    const msg = `Hello, you can sign in to ${school.profile.name || school.name} on Kirwa Analytics from anywhere using your Google account.\n\nSchool Code: ${school.code}\nLogin Link: ${inviteUrl}\n\nTap the link and choose "Continue with Google" to access your teacher account.`;
    return `https://wa.me/?text=${encodeURIComponent(msg)}`;
  }, [inviteUrl, school.code, school.name, school.profile.name]);

  // Pending approvals role selections
  const [approveRole, setApproveRole] = useState<Record<string, Role>>({});
  const [approveClass, setApproveClass] = useState<Record<string, string>>({});

  // Parent link
  const [parentName, setParentName] = useState('');
  const [parentPhone, setParentPhone] = useState('');
  const [childAdm, setChildAdm] = useState(allStudents[0]?.adm || '');
  const [parentPin, setParentPin] = useState('');

  const pending = school.staff.filter((s) => s.status === 'PENDING');
  const approvedRaw = school.staff.filter((s) => s.status === 'APPROVED');
  // Deduplicate by lowercase email so a pre-added staff row and its claimed UID doc don't appear twice
  const approved = useMemo(() => {
    const map = new Map<string, (typeof approvedRaw)[number]>();
    for (const s of approvedRaw) {
      const key = (s.email || s.id).toLowerCase();
      const prev = map.get(key);
      if (!prev || (!prev.userId && s.userId)) {
        map.set(key, s);
      }
    }
    return Array.from(map.values());
  }, [approvedRaw]);

  async function handleCopyInviteLink() {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopiedLink(true);
      toast('Teacher login link copied.', 'success');
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      toast('Could not copy automatically. Copy the link shown in the box.', 'error');
    }
  }

  async function handleSyncExistingInvites() {
    if (!schoolId || !currentUserId) return;
    setSyncingInvites(true);
    try {
      const count = await ensureInvitesForExistingStaff(schoolId, school, currentUserId);
      toast(
        count > 0
          ? `Enabled instant login for ${count} existing staff email(s).`
          : 'No approved staff emails needed syncing.',
        'success',
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not sync staff invites.', 'error');
    } finally {
      setSyncingInvites(false);
    }
  }

  async function handleAddStaff(e: React.FormEvent) {
    e.preventDefault();
    if (!isManager) {
      toast('Only HOE, HOS, or Principal can create staff accounts.', 'error');
      return;
    }
    const cleanEmail = email.trim().toLowerCase();
    if (!name.trim() || !cleanEmail) {
      toast('Enter staff full name and email address.', 'error');
      return;
    }
    if (
      school.hoe.email.toLowerCase() === cleanEmail ||
      school.staff.some((s) => s.email.toLowerCase() === cleanEmail)
    ) {
      toast('That email is already registered in this school.', 'error');
      return;
    }

    const next: SchoolData = {
      ...school,
      staff: [
        ...school.staff,
        {
          id: uid('stf'),
          name: name.trim(),
          email: cleanEmail,
          phone: phone.trim(),
          role,
          className,
          subject: subject.trim(),
          status: 'APPROVED',
          createdAt: new Date().toISOString(),
        },
      ],
    };
    onUpdate(appendAudit(next, session, 'Created staff account', `${cleanEmail} (${role})`));
    setName('');
    setEmail('');
    setPhone('');
    setSubject('');
    toast('Staff account added. Share the teacher login link so they can sign in with Google.', 'success');
  }

  function decidePending(id: string, status: 'APPROVED' | 'REJECTED') {
    const target = school.staff.find((s) => s.id === id);
    if (!target) return;
    const assignedRole = approveRole[id] || target.role || 'TR';
    const assignedClass = approveClass[id] ?? target.className ?? '';
    const next: SchoolData = {
      ...school,
      staff: school.staff.map((s) =>
        s.id === id
          ? { ...s, status, role: status === 'APPROVED' ? assignedRole : s.role, className: assignedClass }
          : s,
      ),
    };
    onUpdate(
      appendAudit(
        next,
        session,
        status === 'APPROVED' ? 'Approved staff request' : 'Rejected staff request',
        target.email,
      ),
    );
    toast(status === 'APPROVED' ? 'Staff member approved.' : 'Request rejected.', 'success');
  }

  async function handleAddParent(e: React.FormEvent) {
    e.preventDefault();
    if (!parentName.trim() || !parentPhone.trim() || !childAdm || parentPin.length < 4) {
      toast('Complete all parent link fields (PIN at least 4 characters).', 'error');
      return;
    }
    const pinHash = await hashSecret(parentPin);
    const next: SchoolData = {
      ...school,
      parents: [
        ...school.parents,
        {
          id: uid('par'),
          name: parentName.trim(),
          phone: parentPhone.trim(),
          adm: childAdm,
          pinHash,
          createdAt: new Date().toISOString(),
        },
      ],
    };
    onUpdate(appendAudit(next, session, 'Linked parent account', `${parentPhone} -> ${childAdm}`));
    setParentName('');
    setParentPhone('');
    setParentPin('');
    toast('Parent account linked.', 'success');
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Teachers, Staff & Accounts"
        description="Manage staff accounts, review pending access requests, and share your school login link so teachers can sign in from anywhere."
      />

      {isManager && (
        <Panel
          title="Anywhere Teacher Login Link"
          subtitle={`School Code: ${school.code}`}
        >
          <div className="space-y-3">
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
              <div className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                <Link2 className="h-4 w-4 shrink-0 text-[#0F627A]" />
                <input
                  type="text"
                  readOnly
                  value={inviteUrl}
                  onFocus={(e) => e.currentTarget.select()}
                  className="w-full min-w-0 bg-transparent font-mono text-xs text-slate-800 outline-none"
                  aria-label="Shareable teacher login link"
                />
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <Button type="button" size="sm" onClick={() => void handleCopyInviteLink()}>
                  {copiedLink ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedLink ? 'Copied' : 'Copy Link'}
                </Button>
                <a
                  href={whatsappInviteHref}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-[34px] items-center justify-center gap-1.5 rounded-lg border border-emerald-600 bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-700"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  Share on WhatsApp
                </a>
                {schoolId && currentUserId && approved.length > 0 && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={syncingInvites}
                    onClick={() => void handleSyncExistingInvites()}
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${syncingInvites ? 'animate-spin' : ''}`} />
                    {syncingInvites ? 'Syncing...' : 'Sync Existing Staff'}
                  </Button>
                )}
              </div>
            </div>
            <p className="text-xs leading-relaxed text-slate-600">
              Teachers whose Google email is added in <strong>Staff Directory</strong> get instant
              access from any phone or computer when they open this link and tap{' '}
              <strong>Continue with Google</strong>. Teachers not yet listed send a request here for
              one-tap approval.
            </p>
          </div>
        </Panel>
      )}

      {isManager && pending.length > 0 && (
        <Panel title="Pending Staff Requests" subtitle={`${pending.length} waiting for approval`}>
          <div className="space-y-3">
            {pending.map((p) => {
              const selectedRole = approveRole[p.id] || p.role || 'TR';
              const matchedClass = classNames.includes(p.className || '') ? p.className || '' : '';
              const selectedClass = approveClass[p.id] ?? matchedClass;
              return (
              <div
                key={p.id}
                className="flex flex-col gap-3 rounded-lg border border-amber-200 bg-amber-50/70 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <p className="text-sm font-semibold text-[#0F1F33]">{p.name}</p>
                  <p className="text-xs text-slate-600">
                    {p.email}
                    {p.phone ? ` · ${p.phone}` : ''}
                  </p>
                  <p className="mt-1 text-xs font-medium text-amber-900">
                    Requested: {ROLE_LABELS[p.role || 'TR']}
                    {p.className ? ` · ${p.className}` : ''}
                    {p.subject ? ` · ${p.subject}` : ''}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    value={selectedRole}
                    onChange={(e) =>
                      setApproveRole((prev) => ({ ...prev, [p.id]: e.target.value as Role }))
                    }
                  >
                    {STAFF_ASSIGNABLE_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {ROLE_LABELS[r]}
                      </option>
                    ))}
                  </select>
                  {classNames.length > 0 && (
                    <select
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      value={selectedClass}
                      onChange={(e) =>
                        setApproveClass((prev) => ({ ...prev, [p.id]: e.target.value }))
                      }
                    >
                      <option value="">All / none</option>
                      {classNames.map((c) => (
                        <option key={c}>{c}</option>
                      ))}
                    </select>
                  )}
                  <Button variant="success" size="sm" onClick={() => decidePending(p.id, 'APPROVED')}>
                    Approve
                  </Button>
                  <Button variant="danger" size="sm" onClick={() => decidePending(p.id, 'REJECTED')}>
                    Reject
                  </Button>
                </div>
              </div>
              );
            })}
          </div>
        </Panel>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {isManager && (
          <Panel title="Create Staff Account">
            <form onSubmit={handleAddStaff} className="space-y-3.5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="Full Name">
                  <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} required />
                </Field>
                <Field label="Phone">
                  <input className={inputCls} value={phone} onChange={(e) => setPhone(e.target.value)} />
                </Field>
              </div>
              <Field label="Email (Login ID)">
                <input
                  className={inputCls}
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </Field>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="Role">
                  <select
                    className={selectCls}
                    value={role}
                    onChange={(e) => setRole(e.target.value as Role)}
                  >
                    {STAFF_ASSIGNABLE_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {ROLE_LABELS[r]}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Assigned Class (optional)">
                  <select
                    className={selectCls}
                    value={className}
                    onChange={(e) => setClassName(e.target.value)}
                  >
                    <option value="">All / none</option>
                    {classNames.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </Field>
              </div>
              <Field label="Assigned Subject (optional)">
                <input
                  className={inputCls}
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="e.g. Mathematics"
                />
              </Field>
              <Button type="submit">Create Staff Account</Button>
            </form>
          </Panel>
        )}

        {isManager && (
          <Panel title="Link Parent to Learner">
            <form onSubmit={handleAddParent} className="space-y-3.5">
              <Field label="Parent / Guardian Name">
                <input
                  className={inputCls}
                  value={parentName}
                  onChange={(e) => setParentName(e.target.value)}
                  required
                />
              </Field>
              <Field label="Parent Phone (Login ID)">
                <input
                  className={`${inputCls} font-mono`}
                  type="tel"
                  value={parentPhone}
                  onChange={(e) => setParentPhone(e.target.value)}
                  placeholder="07XXXXXXXX"
                  required
                />
              </Field>
              <Field label="Child">
                <select
                  className={selectCls}
                  value={childAdm}
                  onChange={(e) => setChildAdm(e.target.value)}
                  required
                >
                  <option value="">Select learner</option>
                  {allStudents.map((st) => (
                    <option key={st.adm} value={st.adm}>
                      {st.name} ({st.adm}) — {st.className}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Parent PIN (4+ chars)">
                <input
                  className={inputCls}
                  type="password"
                  value={parentPin}
                  onChange={(e) => setParentPin(e.target.value)}
                  required
                />
              </Field>
              <Button type="submit">Create Parent Link</Button>
            </form>
          </Panel>
        )}
      </div>

      <Panel title="Staff Directory" subtitle={`${approved.length} active staff account(s)`}>
        <DataTable
          headers={['Name', 'Email', 'Role', 'Class', 'Subject', 'Phone']}
          rows={[
            [
              school.hoe.name,
              school.hoe.email,
              ROLE_LABELS.HOE,
              'All',
              '—',
              school.hoe.phone || '—',
            ],
            ...approved.map((st) => [
              st.name,
              st.email,
              ROLE_LABELS[st.role],
              st.className || '—',
              st.subject || '—',
              st.phone || '—',
            ]),
          ]}
        />
      </Panel>

      <Panel title="Parent Account Links" subtitle={`${school.parents.length} linked parent(s)`}>
        <DataTable
          headers={['Parent Name', 'Phone (Login ID)', 'Child ADM']}
          rows={school.parents.map((p) => [
            p.name,
            <span key={p.id} className="font-mono text-xs tabular-nums">
              {p.phone}
            </span>,
            <span key={`${p.id}-a`} className="font-mono text-xs tabular-nums">
              {p.adm}
            </span>,
          ])}
          emptyText="No parent accounts linked yet."
        />
      </Panel>
    </div>
  );
}

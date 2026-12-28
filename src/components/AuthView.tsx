import React, { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowRight,
  Building2,
  Clock,
  LogOut,
  RefreshCw,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { signInWithGoogle, signOutFromFirebase } from '../lib/firebase';
import {
  CloudMembership,
  createSchoolInCloud,
  requestJoinSchool,
} from '../lib/firestoreStore';
import { ROLE_LABELS, Role, STAFF_ASSIGNABLE_ROLES, SchoolData, SessionIdentity } from '../types/kirwa';
import { Button, Field, inputCls, selectCls, useUI } from './UI';

type OnboardingTab = 'register' | 'join';

export function AuthView({
  user,
  memberships,
  loadingMemberships,
  onRefreshMemberships,
  onSelectMembership,
  onSchoolCreated,
}: {
  user: User | null;
  memberships: CloudMembership[];
  loadingMemberships: boolean;
  onRefreshMemberships: () => Promise<void>;
  onSelectMembership: (m: CloudMembership) => Promise<void>;
  onSchoolCreated: (session: SessionIdentity, school: SchoolData, schoolId: string) => void;
}) {
  const { toast } = useUI();
  const [invitedCode] = useState<string>(() => {
    try {
      const param = new URLSearchParams(window.location.search).get('school');
      return param ? param.trim().toUpperCase() : '';
    } catch {
      return '';
    }
  });
  const [tab, setTab] = useState<OnboardingTab>(() => (invitedCode ? 'join' : 'register'));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Register new school (HOE)
  const [schoolName, setSchoolName] = useState('');
  const [schoolCode, setSchoolCode] = useState('');
  const [county, setCounty] = useState('');
  const [hoeName, setHoeName] = useState(user?.displayName || '');
  const [hoePhone, setHoePhone] = useState('');

  // Join existing school (Staff request or instant invite claim)
  const [joinCode, setJoinCode] = useState(invitedCode);
  const [joinName, setJoinName] = useState(user?.displayName || '');
  const [joinPhone, setJoinPhone] = useState('');
  const [joinRole, setJoinRole] = useState<Role>('TR');
  const [joinClass, setJoinClass] = useState('');
  const [joinSubject, setJoinSubject] = useState('');

  useEffect(() => {
    if (user?.displayName) {
      setHoeName((prev) => prev || user.displayName || '');
      setJoinName((prev) => prev || user.displayName || '');
    }
  }, [user]);

  const approved = memberships.filter((m) => m.status === 'APPROVED');
  const pending = memberships.filter((m) => m.status === 'PENDING');
  const rejected = memberships.filter((m) => m.status === 'REJECTED');

  async function handleGoogleSignIn() {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      await signInWithGoogle();
      toast('Signed in with Google.', 'success');
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user') {
        setError('Sign-in popup was closed before completing. Tap Continue with Google to try again.');
      } else if (code === 'auth/popup-blocked') {
        setError('Popup blocked by browser. Allow popups for this site and tap Continue with Google.');
      } else {
        setError(err instanceof Error ? err.message : 'Google sign-in failed. Please try again.');
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateSchool(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    setError('');
    setNotice('');

    const code = schoolCode.trim().toUpperCase();
    const name = schoolName.trim();
    const full = (hoeName || user.displayName || '').trim();

    if (!name || !code || !full) {
      setError('Enter school name, unique school code, and your full name.');
      return;
    }
    if (!/^[A-Z0-9@._-]{4,24}$/.test(code)) {
      setError('School code must be 4–24 characters using letters, numbers, @, ., _, or -.');
      return;
    }

    setBusy(true);
    try {
      const { schoolId, school } = await createSchoolInCloud(user, {
        name,
        code,
        county: county.trim(),
        hoeName: full,
        hoePhone: hoePhone.trim(),
      });
      const session: SessionIdentity = {
        code: school.code,
        role: 'HOE',
        email: (user.email || '').toLowerCase(),
        name: full,
        createdAt: Date.now(),
      };
      toast(`${name} created and synced to Firebase.`, 'success');
      onSchoolCreated(session, school, schoolId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create school.');
    } finally {
      setBusy(false);
    }
  }

  async function handleJoinSchool(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    setError('');
    setNotice('');

    const code = joinCode.trim().toUpperCase();
    const full = (joinName || user.displayName || '').trim();
    if (!code || full.length < 2) {
      setError('Enter the school code and your full name.');
      return;
    }

    setBusy(true);
    try {
      const existingApproved = approved.find((m) => m.schoolCode.toUpperCase() === code);
      if (existingApproved) {
        try {
          if (window.location.search.includes('school=')) {
            const url = new URL(window.location.href);
            url.searchParams.delete('school');
            window.history.replaceState({}, '', url.toString());
          }
        } catch {
          // ignore
        }
        toast(`Opening ${existingApproved.schoolName}...`, 'success');
        await onSelectMembership(existingApproved);
        return;
      }

      const membership = await requestJoinSchool(
        user,
        code,
        full,
        joinPhone.trim(),
        joinRole,
        joinClass,
        joinSubject,
      );
      if (membership.status === 'APPROVED') {
        try {
          if (window.location.search.includes('school=')) {
            const url = new URL(window.location.href);
            url.searchParams.delete('school');
            window.history.replaceState({}, '', url.toString());
          }
        } catch {
          // ignore
        }
        toast(`Welcome to ${membership.schoolName}! Opening ${ROLE_LABELS[membership.role]} panel...`, 'success');
        await onRefreshMemberships();
        await onSelectMembership(membership);
        return;
      }
      setNotice(
        `Request sent to ${membership.schoolName} (${membership.schoolCode}) as ${ROLE_LABELS[membership.role]}. Once approved, it will open directly to your ${ROLE_LABELS[membership.role]} panel.`,
      );
      setJoinCode('');
      setJoinClass('');
      setJoinSubject('');
      await onRefreshMemberships();
      toast('Staff access request sent.', 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not submit join request.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F5F7FA] flex flex-col lg:flex-row">
      {/* Institutional Panel */}
      <aside className="hidden lg:flex lg:w-[44%] flex-col justify-between bg-[#0F1F33] p-12 text-white">
        <div>
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#0F627A] text-base font-bold">
              KA
            </div>
            <span className="text-lg font-bold tracking-tight">Kirwa Analytics</span>
          </div>

          <h1 className="mt-16 max-w-md text-4xl font-bold leading-[1.15] tracking-tight text-balance">
            Cloud-synced school records, marks, and reports in one fast workspace.
          </h1>
          <p className="mt-5 max-w-md text-sm leading-relaxed text-slate-300">
            Powered by Firebase Authentication and Cloud Firestore for CBC/CBE and 8-4-4 schools.
            Sign in once with Google for fast access across phones, tablets, and computers.
          </p>
        </div>

        <div className="grid grid-cols-3 gap-6 border-t border-white/15 pt-8 text-sm">
          <div>
            <p className="font-mono text-xl font-semibold tabular-nums">12</p>
            <p className="mt-1 text-xs text-slate-300">School portal roles</p>
          </div>
          <div>
            <p className="font-mono text-xl font-semibold tabular-nums">2</p>
            <p className="mt-1 text-xs text-slate-300">CBC &amp; 8-4-4 engines</p>
          </div>
          <div>
            <p className="font-mono text-xl font-semibold tabular-nums">25+</p>
            <p className="mt-1 text-xs text-slate-300">Connected modules</p>
          </div>
        </div>
      </aside>

      {/* Right Card */}
      <main className="flex flex-1 items-center justify-center px-4 py-8 sm:px-8">
        <div className="w-full max-w-[480px]">
          <div className="mb-6 flex items-center gap-3 lg:hidden">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#0F627A] text-sm font-bold text-white">
              KA
            </div>
            <span className="text-lg font-bold tracking-tight text-[#0F1F33]">Kirwa Analytics</span>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8">
            {!user ? (
              <div className="space-y-6">
                <div>
                  <h2 className="text-xl font-bold tracking-tight text-[#0F1F33]">
                    Sign in to Kirwa Analytics
                  </h2>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
                    Fast, secure Google sign-in connected to Firebase Cloud Firestore. Your records
                    stay synced across every device.
                  </p>
                </div>

                {invitedCode && (
                  <div className="rounded-lg border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs leading-relaxed text-sky-900">
                    You&apos;ve been invited to join school code{' '}
                    <span className="font-mono font-semibold">{invitedCode}</span>. Sign in with
                    Google to continue.
                  </div>
                )}

                {error && (
                  <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs leading-relaxed text-red-900">
                    {error}
                  </div>
                )}

                <Button
                  type="button"
                  disabled={busy}
                  onClick={handleGoogleSignIn}
                  className="w-full min-h-[46px] text-sm"
                >
                  <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="currentColor"
                      d="M21.35 11.1h-9.18v2.98h5.27c-.23 1.24-.92 2.29-1.97 2.99v2.48h3.18c1.86-1.71 2.93-4.24 2.93-7.24 0-.4-.04-.8-.1-1.21z"
                    />
                    <path
                      fill="currentColor"
                      opacity="0.8"
                      d="M12.17 22c2.65 0 4.88-.88 6.5-2.38l-3.18-2.48c-.88.59-2 .94-3.32.94-2.55 0-4.72-1.72-5.49-4.04H3.4v2.56A9.83 9.83 0 0 0 12.17 22z"
                    />
                    <path
                      fill="currentColor"
                      opacity="0.65"
                      d="M6.68 14.04a5.9 5.9 0 0 1 0-3.79V7.69H3.4a9.83 9.83 0 0 0 0 8.91l3.28-2.56z"
                    />
                    <path
                      fill="currentColor"
                      opacity="0.9"
                      d="M12.17 6.21c1.44 0 2.74.5 3.76 1.47l2.82-2.82C17.04 3.27 14.82 2.3 12.17 2.3a9.83 9.83 0 0 0-8.77 5.39l3.28 2.56c.77-2.32 2.94-4.04 5.49-4.04z"
                    />
                  </svg>
                  {busy ? 'Signing in...' : 'Continue with Google'}
                </Button>

                <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs leading-relaxed text-slate-600">
                  After signing in, create your new school as <strong>Head of Examination</strong> or
                  join an existing school using your school code.
                </div>
              </div>
            ) : (
              <div className="space-y-5">
                <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
                  <div className="min-w-0">
                    <h2 className="truncate text-lg font-bold tracking-tight text-[#0F1F33]">
                      {user.displayName || 'Welcome'}
                    </h2>
                    <p className="truncate text-xs text-slate-500">{user.email}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void signOutFromFirebase()}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Switch
                  </button>
                </div>

                {error && (
                  <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs leading-relaxed text-red-900">
                    {error}
                  </div>
                )}
                {notice && (
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs leading-relaxed text-emerald-900">
                    {notice}
                  </div>
                )}

                {loadingMemberships ? (
                  <p className="py-6 text-center text-xs text-slate-500">
                    Checking your school workspaces...
                  </p>
                ) : (
                  <>
                    {approved.length > 0 && (
                      <div className="space-y-2">
                        <p className="text-xs font-semibold text-slate-700">Your Schools</p>
                        {approved.map((m) => (
                          <button
                            key={m.schoolId}
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              setBusy(true);
                              onSelectMembership(m)
                                .catch((err) => setError(err instanceof Error ? err.message : 'Failed to open school.'))
                                .finally(() => setBusy(false));
                            }}
                            className="flex w-full items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-left transition-colors hover:border-[#0F627A] hover:bg-white"
                          >
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold text-[#0F1F33]">
                                {m.schoolName}
                              </p>
                              <p className="text-xs text-slate-500">
                                {ROLE_LABELS[m.role]} · <span className="font-mono">{m.schoolCode}</span>
                              </p>
                            </div>
                            <ArrowRight className="h-4 w-4 shrink-0 text-[#0F627A]" />
                          </button>
                        ))}
                      </div>
                    )}

                    {pending.length > 0 && (
                      <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50/70 p-3.5">
                        <div className="flex items-center justify-between">
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-900">
                            <Clock className="h-3.5 w-3.5" />
                            Pending Approval
                          </span>
                          <button
                            type="button"
                            onClick={() => void onRefreshMemberships()}
                            className="inline-flex items-center gap-1 text-xs font-medium text-amber-900 underline"
                          >
                            <RefreshCw className="h-3 w-3" />
                            Refresh
                          </button>
                        </div>
                        {pending.map((m) => (
                          <p key={m.schoolId} className="text-xs text-amber-800">
                            {m.schoolName} (<span className="font-mono">{m.schoolCode}</span>) — requested{' '}
                            <strong>{ROLE_LABELS[m.role]}</strong>
                            {m.className ? ` · ${m.className}` : ''}
                            {m.subject ? ` · ${m.subject}` : ''}. Stay on this screen — your{' '}
                            <strong>{ROLE_LABELS[m.role]}</strong> panel will open automatically the
                            moment your HOE approves.
                          </p>
                        ))}
                      </div>
                    )}

                    {rejected.length > 0 && (
                      <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
                        Previous request declined for:{' '}
                        {rejected.map((m) => m.schoolName).join(', ')}. Contact your HOE for access.
                      </div>
                    )}

                    {/* Segmented Tabs */}
                    <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1">
                      <button
                        type="button"
                        onClick={() => {
                          setTab('register');
                          setError('');
                          setNotice('');
                        }}
                        className={`rounded-md px-2 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                          tab === 'register'
                            ? 'bg-white text-[#0F1F33] shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Register New School
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setTab('join');
                          setError('');
                          setNotice('');
                        }}
                        className={`rounded-md px-2 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                          tab === 'join'
                            ? 'bg-white text-[#0F1F33] shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Join School (Staff)
                      </button>
                    </div>

                    {tab === 'register' ? (
                      <form onSubmit={handleCreateSchool} className="space-y-3.5">
                        <Field label="Official School Name">
                          <input
                            className={inputCls}
                            value={schoolName}
                            onChange={(e) => setSchoolName(e.target.value)}
                            placeholder="e.g. Kirwa Junior School"
                            required
                          />
                        </Field>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <Field label="Unique School Code" hint="4–24 characters">
                            <input
                              className={`${inputCls} font-mono uppercase`}
                              value={schoolCode}
                              onChange={(e) => setSchoolCode(e.target.value)}
                              placeholder="KIRWA@6344"
                              required
                            />
                          </Field>
                          <Field label="County">
                            <input
                              className={inputCls}
                              value={county}
                              onChange={(e) => setCounty(e.target.value)}
                              placeholder="e.g. Nandi"
                            />
                          </Field>
                        </div>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <Field label="HOE Full Name">
                            <input
                              className={inputCls}
                              value={hoeName}
                              onChange={(e) => setHoeName(e.target.value)}
                              placeholder="Your full name"
                              required
                            />
                          </Field>
                          <Field label="Phone (optional)">
                            <input
                              className={inputCls}
                              type="tel"
                              value={hoePhone}
                              onChange={(e) => setHoePhone(e.target.value)}
                              placeholder="07XXXXXXXX"
                            />
                          </Field>
                        </div>
                        <Button type="submit" variant="success" disabled={busy} className="w-full">
                          <Building2 className="h-4 w-4" />
                          {busy ? 'Creating school...' : 'Create School Workspace'}
                        </Button>
                      </form>
                    ) : (
                      <form onSubmit={handleJoinSchool} className="space-y-3.5">
                        <Field label="School Code">
                          <input
                            className={`${inputCls} font-mono uppercase`}
                            value={joinCode}
                            onChange={(e) => setJoinCode(e.target.value)}
                            placeholder="Supplied by your HOE"
                            required
                          />
                        </Field>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <Field label="Your Full Name">
                            <input
                              className={inputCls}
                              value={joinName}
                              onChange={(e) => setJoinName(e.target.value)}
                              placeholder="Full name"
                              required
                            />
                          </Field>
                          <Field label="Phone Number">
                            <input
                              className={inputCls}
                              type="tel"
                              value={joinPhone}
                              onChange={(e) => setJoinPhone(e.target.value)}
                              placeholder="07XXXXXXXX"
                            />
                          </Field>
                        </div>
                        <Field label="Your Role">
                          <select
                            className={selectCls}
                            value={joinRole}
                            onChange={(e) => setJoinRole(e.target.value as Role)}
                          >
                            {STAFF_ASSIGNABLE_ROLES.map((r) => (
                              <option key={r} value={r}>
                                {ROLE_LABELS[r]}
                              </option>
                            ))}
                          </select>
                        </Field>
                        {['CT', 'TR', 'HOD'].includes(joinRole) && (
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <Field label="Class / Stream (optional)">
                              <input
                                className={inputCls}
                                value={joinClass}
                                onChange={(e) => setJoinClass(e.target.value)}
                                placeholder="e.g. Grade 7A"
                              />
                            </Field>
                            <Field label="Subject / Dept (optional)">
                              <input
                                className={inputCls}
                                value={joinSubject}
                                onChange={(e) => setJoinSubject(e.target.value)}
                                placeholder="e.g. Mathematics"
                              />
                            </Field>
                          </div>
                        )}
                        <Button type="submit" variant="success" disabled={busy} className="w-full">
                          <UserPlus className="h-4 w-4" />
                          {busy ? 'Checking access...' : 'Join School'}
                        </Button>
                        <p className="text-[11px] leading-relaxed text-slate-500">
                          When your HOE approves your request, signing in opens directly to your{' '}
                          <strong>{ROLE_LABELS[joinRole]}</strong> panel. Pre-added emails enter
                          immediately.
                        </p>
                      </form>
                    )}
                  </>
                )}
              </div>
            )}
          </div>

          <p className="mt-4 flex items-center justify-center gap-1.5 text-center text-xs text-slate-500">
            <ShieldCheck className="h-3.5 w-3.5 text-[#0F627A]" />
            Secured by Firebase Authentication &amp; Cloud Firestore.
          </p>
        </div>
      </main>
    </div>
  );
}

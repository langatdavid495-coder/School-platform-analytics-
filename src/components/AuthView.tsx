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
import heroCampusImg from '../assets/images/edu_hero_classroom_1798832647838.jpg';
import mobileCampusImg from '../assets/images/edu_mobile_study_1798832648244.jpg';
import { signInWithGoogle, signOutFromFirebase, trackEvent } from '../lib/firebase';
import {
  CloudMembership,
  createSchoolInCloud,
  requestJoinSchool,
} from '../lib/firestoreStore';
import { ROLE_LABELS, Role, STAFF_ASSIGNABLE_ROLES, SchoolData, SessionIdentity } from '../types/kirwa';
import { KirwaLogo } from './KirwaLogo';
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
      trackEvent('login', { method: 'google' });
      toast('Signed in with Google.', 'success');
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      const msg = err instanceof Error ? err.message : String(err);
      if (code === 'auth/popup-closed-by-user') {
        setError('Sign-in popup was closed before completing. Tap Continue with Google to try again.');
      } else if (code === 'auth/popup-blocked') {
        setError('Popup blocked by browser. Allow popups for this site and tap Continue with Google.');
      } else if (code === 'auth/unauthorized-domain' || /unauthorized-domain/i.test(msg)) {
        const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
        setError(
          `Domain "${host}" is not authorized in your Firebase console yet. Please add "${host}" under Firebase Console → Authentication → Settings → Authorized domains.`,
        );
      } else if (code === 'auth/configuration-not-found' || /configuration-not-found/i.test(msg)) {
        setError(
          'Google Sign-In is not enabled yet in this Firebase project. In Firebase Console, go to Authentication → Sign-in method, click Google, toggle Enable, select support email, and click Save.',
        );
      } else {
        setError(msg || 'Google sign-in failed. Please try again.');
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
      trackEvent('school_created', { county: county.trim() || 'unspecified' });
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
    <div className="min-h-screen bg-[#F7F8FA] flex flex-col lg:flex-row lg:items-stretch">
      {/* Desktop Editorial Educational Showcase */}
      <aside className="relative hidden lg:flex lg:w-[50%] xl:w-[52%] flex-col justify-between overflow-hidden bg-[#0F1E4A] p-12 xl:p-14 text-white">
        <img
          src={heroCampusImg}
          alt="Students studying with books, globe, and teacher explaining geometry inside a sunlit classroom"
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full object-cover object-center"
        />
        <div
          className="absolute inset-0 bg-gradient-to-t from-[#0F1E4A]/95 via-[#172D6B]/55 to-[#0F1E4A]/35"
          aria-hidden="true"
        />

        <div className="relative z-10 flex items-center gap-3">
          <KirwaLogo size="md" tone="light" />
          <span className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap">
            Kirwa Analytics
          </span>
        </div>

        <div className="relative z-10 max-w-lg">
          <div className="mb-4 h-1 w-12 rounded-full bg-[#F59E0B]" aria-hidden="true" />
          <h1
            className="font-display font-bold leading-[1.06] tracking-tight text-white text-balance"
            style={{ fontSize: 'clamp(2.25rem, 3.3vw, 3.35rem)' }}
          >
            Built for Kenyan classrooms and excellence.
          </h1>
          <p className="mt-5 max-w-md text-[15px] leading-relaxed text-blue-100">
            A modern academic platform for CBC/CBE and 8-4-4 schools — marks entry, merit
            broadsheets, report forms, M-Pesa billing, and live sync across every teacher’s phone.
          </p>

          <div className="mt-9 grid grid-cols-3 gap-6 border-t border-white/20 pt-6">
            <div>
              <p className="font-display text-base font-bold text-[#FDE68A]">CBC &amp; 8-4-4</p>
              <p className="mt-1 text-xs leading-snug text-blue-100/90">Dual grading engines</p>
            </div>
            <div>
              <p className="font-display text-base font-bold text-[#FDE68A]">Live Sync</p>
              <p className="mt-1 text-xs leading-snug text-blue-100/90">Marks update on every phone</p>
            </div>
            <div>
              <p className="font-display text-base font-bold text-[#FDE68A]">Release Ready</p>
              <p className="mt-1 text-xs leading-snug text-blue-100/90">Broadsheets &amp; PDF slips</p>
            </div>
          </div>

          <div className="mt-8 flex items-center gap-3 border-t border-white/15 pt-5">
            <KirwaLogo size="sm" tone="light" />
            <div>
              <p className="text-xs font-semibold text-white">Emmanuel Cheborge</p>
              <p className="text-[11px] text-blue-200">Founder, Kirwa Analytics</p>
            </div>
          </div>
        </div>
      </aside>

      {/* Mobile Educational Study Header */}
      <div className="relative h-56 w-full overflow-hidden bg-[#0F1E4A] lg:hidden">
        <img
          src={mobileCampusImg}
          alt="Students studying together outdoors with textbooks, geometry sets, and tablets"
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover object-[50%_78%]"
        />
        <div
          className="absolute inset-0 bg-gradient-to-t from-[#0F1E4A]/92 via-[#172D6B]/45 to-[#0F1E4A]/25"
          aria-hidden="true"
        />
        <div className="absolute inset-0 flex flex-col justify-between p-5 text-white">
          <div className="flex items-center gap-2.5">
            <KirwaLogo size="sm" tone="light" />
            <span className="font-display text-base font-bold tracking-tight whitespace-nowrap">
              Kirwa Analytics
            </span>
          </div>
          <div>
            <h1 className="font-display text-2xl font-bold leading-tight tracking-tight text-balance">
              Academic records &amp; marks, built for schools.
            </h1>
            <p className="mt-1 text-xs text-blue-100">
              CBC/CBE &amp; 8-4-4 · Real-time sync across devices
            </p>
          </div>
        </div>
      </div>

      {/* Right Authentication & Onboarding Workspace */}
      <main className="flex flex-1 flex-col items-center justify-center px-4 py-8 sm:px-8 lg:px-12 lg:py-12">
        <div className="animate-soft-in w-full max-w-[490px]">
          <div className="rounded-2xl border border-[#E4E7EC] bg-white p-6 sm:p-8">
            {!user ? (
              <div className="space-y-6">
                <div>
                  <p className="text-xs font-medium text-[#1E3A8A]">School Portal</p>
                  <h2 className="mt-1.5 font-display text-2xl font-semibold tracking-tight text-[#111827]">
                    Welcome back
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600">
                    Sign in with Google to open your school workspace, enter marks, or join your
                    school as a teacher or administrator.
                  </p>
                </div>

                {invitedCode && (
                  <div className="rounded-xl border border-sky-200 bg-sky-50/80 px-4 py-3 text-xs leading-relaxed text-sky-950">
                    You&apos;ve been invited to join school code{' '}
                    <span className="font-mono font-semibold">{invitedCode}</span>. Sign in with
                    Google to continue straight to your school.
                  </div>
                )}

                {error && (
                  <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs leading-relaxed text-red-900">
                    {error}
                  </div>
                )}

                <Button
                  type="button"
                  disabled={busy}
                  onClick={handleGoogleSignIn}
                  className="w-full min-h-[48px] text-sm font-semibold"
                >
                  <span className="flex h-6 w-6 items-center justify-center rounded-md bg-white">
                    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="#4285F4"
                        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                      />
                    </svg>
                  </span>
                  {busy ? 'Signing in...' : 'Continue with Google'}
                </Button>

                <div className="border-t border-slate-100 pt-5 space-y-2.5 text-xs leading-relaxed text-slate-600">
                  <p>
                    <strong className="font-semibold text-[#111827]">Heads of Examination:</strong>{' '}
                    Register your school and get a unique shareable code for your staff.
                  </p>
                  <p>
                    <strong className="font-semibold text-[#111827]">Teachers &amp; Staff:</strong>{' '}
                    Enter your school code or open your invite link to jump straight to your panel.
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-5">
                <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
                  <div className="min-w-0">
                    <h2 className="truncate font-display text-xl font-semibold tracking-tight text-[#111827]">
                      {user.displayName || 'Welcome'}
                    </h2>
                    <p className="truncate text-xs text-slate-500">{user.email}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void signOutFromFirebase()}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-[#111827]"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Switch
                  </button>
                </div>

                {error && (
                  <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs leading-relaxed text-red-900">
                    {error}
                  </div>
                )}
                {notice && (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs leading-relaxed text-emerald-900">
                    {notice}
                  </div>
                )}

                {loadingMemberships ? (
                  <div className="space-y-2.5 py-4">
                    <div className="h-14 animate-pulse rounded-xl bg-slate-100" />
                    <div className="h-14 animate-pulse rounded-xl bg-slate-100" />
                    <p className="pt-1 text-center text-xs text-slate-500">
                      Checking your school workspaces...
                    </p>
                  </div>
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
                            className="group flex w-full items-center justify-between rounded-xl border border-slate-200 bg-[#F8FAFC] px-4 py-3.5 text-left transition-all duration-150 hover:border-[#1E3A8A] hover:bg-white hover:shadow-[0_4px_14px_rgba(11,107,124,0.08)]"
                          >
                            <div className="min-w-0">
                              <p className="truncate font-display text-sm font-semibold text-[#111827]">
                                {m.schoolName}
                              </p>
                              <p className="mt-0.5 text-xs text-slate-500">
                                {ROLE_LABELS[m.role]} · <span className="font-mono">{m.schoolCode}</span>
                              </p>
                            </div>
                            <ArrowRight className="h-4 w-4 shrink-0 text-[#1E3A8A] transition-transform duration-150 group-hover:translate-x-0.5" />
                          </button>
                        ))}
                      </div>
                    )}

                    {pending.length > 0 && (
                      <div className="space-y-2 rounded-xl border border-amber-200/90 bg-amber-50/70 p-4">
                        <div className="flex items-center justify-between">
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-950">
                            <Clock className="h-3.5 w-3.5 text-amber-700" />
                            Pending Approval
                          </span>
                          <button
                            type="button"
                            onClick={() => void onRefreshMemberships()}
                            className="inline-flex items-center gap-1 text-xs font-medium text-amber-900 underline underline-offset-2 hover:text-amber-950"
                          >
                            <RefreshCw className="h-3 w-3" />
                            Refresh
                          </button>
                        </div>
                        {pending.map((m) => (
                          <p key={m.schoolId} className="text-xs leading-relaxed text-amber-900">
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
                      <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
                        Previous request declined for:{' '}
                        {rejected.map((m) => m.schoolName).join(', ')}. Contact your HOE for access.
                      </div>
                    )}

                    {/* Segmented Tabs */}
                    <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
                      <button
                        type="button"
                        onClick={() => {
                          setTab('register');
                          setError('');
                          setNotice('');
                        }}
                        className={`rounded-lg px-2 py-2 text-xs font-semibold transition-all duration-150 whitespace-nowrap ${
                          tab === 'register'
                            ? 'bg-white text-[#111827] shadow-sm'
                            : 'text-slate-600 hover:text-[#111827]'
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
                        className={`rounded-lg px-2 py-2 text-xs font-semibold transition-all duration-150 whitespace-nowrap ${
                          tab === 'join'
                            ? 'bg-white text-[#111827] shadow-sm'
                            : 'text-slate-600 hover:text-[#111827]'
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
                        <Button type="submit" variant="primary" disabled={busy} className="w-full min-h-[46px]">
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
                        <Button type="submit" variant="primary" disabled={busy} className="w-full min-h-[46px]">
                          <UserPlus className="h-4 w-4" />
                          {busy ? 'Checking access...' : 'Join School'}
                        </Button>
                        <p className="text-xs leading-relaxed text-slate-500">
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

          <p className="mt-5 flex items-center justify-center gap-1.5 text-center text-xs text-slate-500">
            <ShieldCheck className="h-3.5 w-3.5 text-[#1E3A8A]" />
            Secured by Firebase Authentication &amp; Cloud Firestore
          </p>
        </div>
      </main>
    </div>
  );
}

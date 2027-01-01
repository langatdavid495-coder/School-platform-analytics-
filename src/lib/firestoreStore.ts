import type { User } from 'firebase/auth';
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type {
  AnnouncementItem,
  AttendanceRecord,
  AuditLog,
  CalendarEvent,
  ClassStream,
  CompetencyRecord,
  DisciplineRecord,
  ExamCycle,
  FeePayment,
  FeeStructure,
  GradeRelease,
  HomeworkItem,
  InventoryItem,
  LibraryBook,
  OnlineExam,
  ParentLink,
  PayrollRecord,
  PromotionRecord,
  Role,
  SchemeEntry,
  SchoolData,
  StaffAccount,
  StudentRecord,
  TimetableEntry,
  TransferRecord,
} from '../types/kirwa';
import { OperationType, db, handleFirestoreError } from './firebase';
import { normalizeSchool } from './storage';

export interface CloudMembership {
  userId: string;
  schoolId: string;
  schoolCode: string;
  schoolName: string;
  role: Role;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  className?: string;
  subject?: string;
}

export function sanitizeId(raw: string, fallback = 'id'): string {
  const trimmed = String(raw || '').trim();
  const safe = trimmed.replace(/[^a-zA-Z0-9_\-]/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '');
  if (!safe) return fallback;
  return safe.slice(0, 120);
}

export function schoolCodeKey(rawCode: string): string {
  return sanitizeId(rawCode.trim().toUpperCase(), 'SCHOOL').slice(0, 32);
}

export function emailInviteId(email: string): string {
  return String(email || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '_')
    .slice(0, 128);
}

function clamp(val: unknown, max: number): string {
  return String(val ?? '').slice(0, max);
}

function sanitizeMarks(marks: StudentRecord['marks'] | undefined): StudentRecord['marks'] {
  const out: StudentRecord['marks'] = {};
  if (!marks || typeof marks !== 'object') return out;
  Object.entries(marks)
    .slice(0, 55)
    .forEach(([exam, subs]) => {
      if (!subs || typeof subs !== 'object') return;
      const cleanSubs: Record<string, { raw: number; outOf: number; pct: number; grade: string; updatedAt?: string }> = {};
      Object.entries(subs).forEach(([sub, entry]) => {
        cleanSubs[sub] = {
          raw: Number(entry?.raw ?? 0),
          outOf: Number(entry?.outOf ?? 100),
          pct: Number(entry?.pct ?? 0),
          grade: clamp(entry?.grade ?? '', 12),
          updatedAt: entry?.updatedAt ? clamp(entry.updatedAt, 40) : '',
        };
      });
      out[exam] = cleanSubs;
    });
  return out;
}

function stripSecretsFromRecord<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const copy: Record<string, unknown> = {};
  Object.entries(obj).forEach(([k, v]) => {
    if (/pass|pin|secret|token|credential|salt|hash/i.test(k)) return;
    if (v === undefined) return;
    if (k === 'dataUrl' && typeof v === 'string' && v.length > 220000) {
      copy[k] = '';
      return;
    }
    if (Array.isArray(v) && k === 'submissions') {
      copy[k] = v.map((item) => {
        if (item && typeof item === 'object') {
          return stripSecretsFromRecord(item as Record<string, unknown>);
        }
        return item;
      });
      return;
    }
    copy[k] = v;
  });
  return copy;
}

function isManagerRole(role: Role): boolean {
  return ['HOE', 'HOS', 'PRINCIPAL'].includes(role);
}

function isFinanceRole(role: Role): boolean {
  return ['HOE', 'HOS', 'PRINCIPAL', 'BURSAR'].includes(role);
}

function isStaffRole(role: Role): boolean {
  return !['LEARNER', 'PARENT'].includes(role);
}

function isReleaseRole(role: Role): boolean {
  return ['HOE', 'HOS', 'PRINCIPAL', 'DEPUTY', 'HOD'].includes(role);
}

export async function ensureUserProfile(user: User): Promise<string> {
  const path = `users/${user.uid}`;
  try {
    const ref = doc(db, 'users', user.uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return String(snap.data()?.defaultSchoolId || '');
    }
    await setDoc(ref, {
      userId: user.uid,
      email: clamp((user.email || '').toLowerCase(), 160),
      displayName: clamp(user.displayName || user.email?.split('@')[0] || 'User', 120),
      defaultSchoolId: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return '';
  } catch (err) {
    // If offline or permission denied, log warning and return gracefully without crashing
    console.warn('ensureUserProfile offline/network notice:', err);
    return '';
  }
}

export async function setDefaultSchoolId(uid: string, schoolId: string): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      defaultSchoolId: clamp(schoolId, 128),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function loadUserMemberships(uid: string): Promise<CloudMembership[]> {
  const path = `userMemberships/${uid}/schools`;
  try {
    const q = query(
      collection(db, 'userMemberships', uid, 'schools'),
      where('userId', '==', uid),
      limit(20),
    );
    const snap = await getDocs(q);
    const baseList: CloudMembership[] = snap.docs.map((d) => {
      const data = d.data();
      return {
        userId: String(data.userId || uid),
        schoolId: String(data.schoolId || d.id),
        schoolCode: String(data.schoolCode || ''),
        schoolName: String(data.schoolName || ''),
        role: (data.role || 'TR') as Role,
        status: (data.status || 'PENDING') as CloudMembership['status'],
        className: data.className ? String(data.className) : '',
        subject: data.subject ? String(data.subject) : '',
      };
    });

    // Reconcile any PENDING entry against the authoritative /schools/{schoolId}/members/{uid} doc
    // so teachers approved earlier (when userMemberships wasn't updated) get straight in.
    const reconciled = await Promise.all(
      baseList.map(async (m) => {
        if (m.status !== 'PENDING') return m;
        try {
          const memSnap = await getDoc(doc(db, 'schools', m.schoolId, 'members', uid));
          if (!memSnap.exists()) return m;
          const mem = memSnap.data();
          const memStatus = String(mem.status || 'PENDING') as CloudMembership['status'];
          if (memStatus !== 'PENDING') {
            return {
              ...m,
              role: (mem.role || m.role || 'TR') as Role,
              status: memStatus,
              className: mem.className !== undefined ? String(mem.className || '') : m.className,
              subject: mem.subject !== undefined ? String(mem.subject || '') : m.subject,
            };
          }
        } catch {
          // Ignore transient read errors; keep existing status
        }
        return m;
      }),
    );

    return reconciled;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export function subscribeUserMemberships(
  uid: string,
  onUpdate: (memberships: CloudMembership[]) => void,
  onError?: (err: Error) => void,
): () => void {
  const path = `userMemberships/${uid}/schools`;
  const q = query(
    collection(db, 'userMemberships', uid, 'schools'),
    where('userId', '==', uid),
    limit(20),
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => {
        const data = d.data();
        return {
          userId: String(data.userId || uid),
          schoolId: String(data.schoolId || d.id),
          schoolCode: String(data.schoolCode || ''),
          schoolName: String(data.schoolName || ''),
          role: (data.role || 'TR') as Role,
          status: (data.status || 'PENDING') as CloudMembership['status'],
          className: data.className ? String(data.className) : '',
          subject: data.subject ? String(data.subject) : '',
        };
      });
      onUpdate(list);
    },
    (err) => {
      console.error('Membership listener error:', path, err);
      onError?.(err instanceof Error ? err : new Error(String(err)));
    },
  );
}

export function subscribeSchoolMember(
  base: CloudMembership,
  uid: string,
  onUpdate: (updated: CloudMembership) => void,
): () => void {
  const ref = doc(db, 'schools', base.schoolId, 'members', uid);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) return;
      const mem = snap.data();
      const memStatus = String(mem.status || 'PENDING') as CloudMembership['status'];
      onUpdate({
        ...base,
        role: (mem.role || base.role || 'TR') as Role,
        status: memStatus,
        className: mem.className !== undefined ? String(mem.className || '') : base.className,
        subject: mem.subject !== undefined ? String(mem.subject || '') : base.subject,
      });
    },
    (err) => {
      console.error('Member status listener error:', `schools/${base.schoolId}/members/${uid}`, err);
    },
  );
}

export function subscribeGradeReleases(
  schoolId: string,
  onUpdate: (releases: GradeRelease[]) => void,
): () => void {
  const q = query(
    collection(db, 'schools', schoolId, 'gradeReleases'),
    where('schoolId', '==', schoolId),
    limit(100),
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => (d.data().payload || {}) as GradeRelease)
        .filter((r) => Boolean(r.key && r.grade));
      list.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
      onUpdate(list);
    },
    (err) => {
      console.error('Grade releases listener error:', `schools/${schoolId}/gradeReleases`, err);
    },
  );
}

export function subscribeExams(
  schoolId: string,
  onUpdate: (exams: ExamCycle[]) => void,
): () => void {
  const q = query(
    collection(db, 'schools', schoolId, 'exams'),
    where('schoolId', '==', schoolId),
    limit(100),
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => {
          const e = (d.data().payload || {}) as Partial<ExamCycle>;
          return {
            id: e.id || d.id,
            name: String(e.name || ''),
            term: String(e.term || 'Term 1'),
            type: (e.type || 'Regular') as ExamCycle['type'],
            date: String(e.date || ''),
            released: Boolean(e.released),
            releaseDate: e.releaseDate,
            releasedClasses: Array.isArray(e.releasedClasses) ? e.releasedClasses.map(String) : [],
          };
        })
        .filter((e) => Boolean(e.name));
      onUpdate(list);
    },
    (err) => {
      console.error('Exams listener error:', `schools/${schoolId}/exams`, err);
    },
  );
}

export function subscribeStudents(
  schoolId: string,
  onUpdate: (students: Array<Record<string, unknown>>) => void,
): () => void {
  const q = query(
    collection(db, 'schools', schoolId, 'students'),
    where('schoolId', '==', schoolId),
    limit(1000),
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => d.data());
      onUpdate(list);
    },
    (err) => {
      console.error('Students listener error:', `schools/${schoolId}/students`, err);
    },
  );
}

export async function lookupSchoolCode(
  rawCode: string,
): Promise<{ schoolId: string; code: string; schoolName: string } | null> {
  const key = schoolCodeKey(rawCode);
  const path = `schoolCodes/${key}`;
  try {
    const snap = await getDoc(doc(db, 'schoolCodes', key));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      schoolId: String(d.schoolId || ''),
      code: String(d.code || rawCode.trim().toUpperCase()),
      schoolName: String(d.schoolName || ''),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function createSchoolInCloud(
  user: User,
  input: {
    name: string;
    code: string;
    county: string;
    hoeName: string;
    hoePhone: string;
  },
): Promise<{ schoolId: string; school: SchoolData; membership: CloudMembership }> {
  const code = clamp(input.code.trim().toUpperCase(), 32);
  const codeKey = schoolCodeKey(code);
  const schoolId = codeKey;
  const email = clamp((user.email || '').toLowerCase(), 160);
  const name = clamp(input.name.trim(), 160);
  const county = clamp(input.county.trim(), 80);
  const hoeName = clamp(input.hoeName.trim() || user.displayName || 'Head of Examination', 120);
  const hoePhone = clamp(input.hoePhone.trim(), 40);

  // Verify code is available first
  const existingCode = await lookupSchoolCode(code);
  if (existingCode) {
    throw new Error(`School code "${code}" is already registered in the cloud.`);
  }

  const batch = writeBatch(db);
  const schoolRef = doc(db, 'schools', schoolId);
  const memberRef = doc(db, 'schools', schoolId, 'members', user.uid);
  const memIndexRef = doc(db, 'userMemberships', user.uid, 'schools', schoolId);
  const codeRef = doc(db, 'schoolCodes', codeKey);

  const profile = {
    name,
    motto: '',
    email,
    phone: hoePhone,
    county,
    term: 'Term 1',
    logo: '',
  };

  batch.set(schoolRef, {
    schoolId,
    code,
    name,
    county,
    ownerId: user.uid,
    hoeName,
    hoeEmail: email,
    hoePhone,
    profile,
    locked: false,
    gradingScale: null,
    mpesaEndpoint: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(memberRef, {
    id: user.uid,
    schoolId,
    userId: user.uid,
    name: hoeName,
    email,
    phone: hoePhone,
    role: 'HOE',
    className: '',
    subject: '',
    status: 'APPROVED',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(memIndexRef, {
    userId: user.uid,
    schoolId,
    schoolCode: code,
    schoolName: name,
    role: 'HOE',
    status: 'APPROVED',
    className: '',
    subject: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(codeRef, {
    codeKey,
    code,
    schoolId,
    schoolName: name,
    ownerId: user.uid,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    await setDefaultSchoolId(user.uid, schoolId).catch(() => undefined);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `schools/${schoolId}`);
  }

  const school = normalizeSchool(
    {
      code,
      name,
      county,
      profile,
      hoe: { name: hoeName, email, phone: hoePhone },
      createdAt: new Date().toISOString(),
    },
    code,
  );

  return {
    schoolId,
    school,
    membership: {
      userId: user.uid,
      schoolId,
      schoolCode: code,
      schoolName: name,
      role: 'HOE',
      status: 'APPROVED',
    },
  };
}

export async function requestJoinSchool(
  user: User,
  rawCode: string,
  fullName: string,
  phone: string,
  requestedRole: Role = 'TR',
  requestedClass = '',
  requestedSubject = '',
): Promise<CloudMembership> {
  const found = await lookupSchoolCode(rawCode);
  if (!found) {
    throw new Error(`School code "${rawCode.trim().toUpperCase()}" was not found. Check the code with your HOE.`);
  }

  const email = clamp((user.email || '').toLowerCase(), 160);
  const name = clamp(fullName.trim() || user.displayName || email, 120);
  const cleanPhone = clamp(phone.trim(), 40);
  const safeRequestedRole: Role =
    requestedRole && requestedRole !== 'HOE' && requestedRole !== 'LEARNER' && requestedRole !== 'PARENT'
      ? requestedRole
      : 'TR';
  const cleanReqClass = clamp(requestedClass.trim(), 80);
  const cleanReqSubject = clamp(requestedSubject.trim(), 80);

  // Check for a pre-approved staff invite matching this verified Google email
  const invId = emailInviteId(email);
  let claimedInvite: {
    role: Role;
    className: string;
    subject: string;
    name: string;
  } | null = null;

  if (invId && email.includes('@')) {
    try {
      const invSnap = await getDoc(doc(db, 'schools', found.schoolId, 'invites', invId));
      if (invSnap.exists()) {
        const inv = invSnap.data();
        const invRole = String(inv.role || 'TR') as Role;
        if (
          inv.status === 'APPROVED' &&
          String(inv.email || '').toLowerCase() === email &&
          invRole !== 'HOE'
        ) {
          claimedInvite = {
            role: invRole,
            className: clamp(inv.className || '', 80),
            subject: clamp(inv.subject || '', 80),
            name: clamp(name || inv.name || email, 120),
          };
        }
      }
    } catch {
      // No pre-approved invite or not accessible; fall back to PENDING request
    }
  }

  const batch = writeBatch(db);
  if (claimedInvite) {
    batch.set(doc(db, 'schools', found.schoolId, 'members', user.uid), {
      id: user.uid,
      schoolId: found.schoolId,
      userId: user.uid,
      name: claimedInvite.name,
      email,
      phone: cleanPhone,
      role: claimedInvite.role,
      className: claimedInvite.className,
      subject: claimedInvite.subject,
      status: 'APPROVED',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'userMemberships', user.uid, 'schools', found.schoolId), {
      userId: user.uid,
      schoolId: found.schoolId,
      schoolCode: found.code,
      schoolName: found.schoolName,
      role: claimedInvite.role,
      status: 'APPROVED',
      className: claimedInvite.className,
      subject: claimedInvite.subject,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    try {
      await batch.commit();
      await setDefaultSchoolId(user.uid, found.schoolId).catch(() => undefined);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `schools/${found.schoolId}/members/${user.uid}`);
    }

    return {
      userId: user.uid,
      schoolId: found.schoolId,
      schoolCode: found.code,
      schoolName: found.schoolName,
      role: claimedInvite.role,
      status: 'APPROVED',
      className: claimedInvite.className,
      subject: claimedInvite.subject,
    };
  }

  batch.set(doc(db, 'schools', found.schoolId, 'members', user.uid), {
    id: user.uid,
    schoolId: found.schoolId,
    userId: user.uid,
    name,
    email,
    phone: cleanPhone,
    role: safeRequestedRole,
    className: cleanReqClass,
    subject: cleanReqSubject,
    status: 'PENDING',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'userMemberships', user.uid, 'schools', found.schoolId), {
    userId: user.uid,
    schoolId: found.schoolId,
    schoolCode: found.code,
    schoolName: found.schoolName,
    role: safeRequestedRole,
    status: 'PENDING',
    className: cleanReqClass,
    subject: cleanReqSubject,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `schools/${found.schoolId}/members/${user.uid}`);
  }

  return {
    userId: user.uid,
    schoolId: found.schoolId,
    schoolCode: found.code,
    schoolName: found.schoolName,
    role: safeRequestedRole,
    status: 'PENDING',
    className: cleanReqClass,
    subject: cleanReqSubject,
  };
}

async function upsertStaffInvite(
  schoolId: string,
  schoolCode: string,
  schoolName: string,
  uid: string,
  st: StaffAccount,
): Promise<void> {
  const cleanEmail = clamp((st.email || '').trim().toLowerCase(), 160);
  if (!cleanEmail || !cleanEmail.includes('@') || st.role === 'HOE') return;
  const invId = emailInviteId(cleanEmail);
  if (!invId) return;
  const invRef = doc(db, 'schools', schoolId, 'invites', invId);
  const invStatus: 'APPROVED' | 'REVOKED' = st.status === 'APPROVED' ? 'APPROVED' : 'REVOKED';
  const existing = await getDoc(invRef);
  if (existing.exists()) {
    await updateDoc(invRef, {
      schoolName: clamp(schoolName, 160),
      name: clamp(st.name || cleanEmail, 120),
      role: st.role,
      className: clamp(st.className || '', 80),
      subject: clamp(st.subject || '', 80),
      status: invStatus,
      updatedAt: serverTimestamp(),
    });
  } else {
    await setDoc(invRef, {
      id: invId,
      schoolId,
      schoolCode: clamp(schoolCode, 32),
      schoolName: clamp(schoolName, 160),
      email: cleanEmail,
      name: clamp(st.name || cleanEmail, 120),
      role: st.role,
      className: clamp(st.className || '', 80),
      subject: clamp(st.subject || '', 80),
      status: invStatus,
      createdBy: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
}

export async function ensureInvitesForExistingStaff(
  schoolId: string,
  school: SchoolData,
  uid: string,
): Promise<number> {
  let count = 0;
  for (const st of school.staff) {
    if (st.status !== 'APPROVED' || st.role === 'HOE') continue;
    const cleanEmail = (st.email || '').trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) continue;
    try {
      await upsertStaffInvite(schoolId, school.code, school.name, uid, st);
      count += 1;
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.WRITE,
        `schools/${schoolId}/invites/${emailInviteId(cleanEmail)}`,
      );
    }
  }
  return count;
}

async function fetchRecordCollection<T>(
  schoolId: string,
  subName: string,
  maxDocs: number,
): Promise<T[]> {
  const path = `schools/${schoolId}/${subName}`;
  try {
    const q = query(
      collection(db, 'schools', schoolId, subName),
      where('schoolId', '==', schoolId),
      limit(maxDocs),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return (data.payload || {}) as T;
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function loadSchoolFromCloud(
  schoolId: string,
  role: Role,
): Promise<SchoolData> {
  const rootPath = `schools/${schoolId}`;
  let rootData: Record<string, unknown>;
  try {
    const rootSnap = await getDoc(doc(db, 'schools', schoolId));
    if (!rootSnap.exists()) {
      throw new Error('School workspace document no longer exists.');
    }
    rootData = rootSnap.data();
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, rootPath);
  }

  const staffAccess = isStaffRole(role);
  const managerAccess = isManagerRole(role);
  const financeAccess = isFinanceRole(role);

  const classesPromise = (async () => {
    try {
      const q = query(
        collection(db, 'schools', schoolId, 'classes'),
        where('schoolId', '==', schoolId),
        limit(100),
      );
      return await getDocs(q);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, `schools/${schoolId}/classes`);
    }
  })();

  const studentsPromise = (async () => {
    try {
      const q = query(
        collection(db, 'schools', schoolId, 'students'),
        where('schoolId', '==', schoolId),
        limit(500),
      );
      return await getDocs(q);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, `schools/${schoolId}/students`);
    }
  })();

  const membersPromise = staffAccess
    ? (async () => {
        try {
          const q = query(
            collection(db, 'schools', schoolId, 'members'),
            where('schoolId', '==', schoolId),
            limit(200),
          );
          return await getDocs(q);
        } catch (err) {
          handleFirestoreError(err, OperationType.LIST, `schools/${schoolId}/members`);
        }
      })()
    : Promise.resolve(null);

  const auditPromise = managerAccess
    ? (async () => {
        try {
          const q = query(
            collection(db, 'schools', schoolId, 'auditLogs'),
            where('schoolId', '==', schoolId),
            limit(200),
          );
          return await getDocs(q);
        } catch (err) {
          handleFirestoreError(err, OperationType.LIST, `schools/${schoolId}/auditLogs`);
        }
      })()
    : Promise.resolve(null);

  const [
    classesSnap,
    studentsSnap,
    membersSnap,
    auditSnap,
    exams,
    feeStructures,
    feePayments,
    attendance,
    payroll,
    discipline,
    books,
    onlineExams,
    homework,
    schemesOfWork,
    timetable,
    inventory,
    announcements,
    competencies,
    calendar,
    promotions,
    transfers,
    gradeReleases,
    parents,
  ] = await Promise.all([
    classesPromise,
    studentsPromise,
    membersPromise,
    auditPromise,
    fetchRecordCollection<ExamCycle>(schoolId, 'exams', 100),
    fetchRecordCollection<FeeStructure>(schoolId, 'feeStructures', 100),
    fetchRecordCollection<FeePayment>(schoolId, 'feePayments', 400),
    fetchRecordCollection<AttendanceRecord>(schoolId, 'attendance', 400),
    financeAccess ? fetchRecordCollection<PayrollRecord>(schoolId, 'payroll', 200) : Promise.resolve([]),
    staffAccess ? fetchRecordCollection<DisciplineRecord>(schoolId, 'discipline', 200) : Promise.resolve([]),
    fetchRecordCollection<LibraryBook>(schoolId, 'books', 200),
    fetchRecordCollection<OnlineExam>(schoolId, 'onlineExams', 100),
    fetchRecordCollection<HomeworkItem>(schoolId, 'homework', 100),
    staffAccess ? fetchRecordCollection<SchemeEntry>(schoolId, 'schemes', 200) : Promise.resolve([]),
    fetchRecordCollection<TimetableEntry>(schoolId, 'timetable', 250),
    staffAccess ? fetchRecordCollection<InventoryItem>(schoolId, 'inventory', 200) : Promise.resolve([]),
    fetchRecordCollection<AnnouncementItem>(schoolId, 'announcements', 100),
    fetchRecordCollection<CompetencyRecord>(schoolId, 'competencies', 250),
    fetchRecordCollection<CalendarEvent>(schoolId, 'calendar', 100),
    staffAccess ? fetchRecordCollection<PromotionRecord>(schoolId, 'promotions', 100) : Promise.resolve([]),
    staffAccess ? fetchRecordCollection<TransferRecord>(schoolId, 'transfers', 150) : Promise.resolve([]),
    fetchRecordCollection<GradeRelease>(schoolId, 'gradeReleases', 100),
    staffAccess ? fetchRecordCollection<ParentLink>(schoolId, 'parents', 300) : Promise.resolve([]),
  ]);

  const classes: Record<string, ClassStream> = {};
  classesSnap.docs.forEach((d) => {
    const c = d.data();
    const cn = String(c.name || d.id);
    classes[cn] = {
      system: (c.system === '844' ? '844' : 'CBC'),
      pathway: String(c.pathway || ''),
      subjects: Array.isArray(c.subjects) ? c.subjects.map(String) : [],
      students: {},
      teacherEmail: String(c.teacherEmail || ''),
    };
  });

  studentsSnap.docs.forEach((d) => {
    const st = d.data();
    const cn = String(st.className || '');
    const adm = String(st.adm || d.id);
    if (!cn) return;
    if (!classes[cn]) {
      classes[cn] = { system: 'CBC', pathway: '', subjects: [], students: {}, teacherEmail: '' };
    }
    classes[cn].students[adm] = {
      adm,
      name: String(st.name || adm),
      className: cn,
      parentPhone: String(st.parentPhone || ''),
      assessmentNumber: String(st.assessmentNumber || ''),
      pathway: String(st.pathway || ''),
      stream: String(st.stream || ''),
      marks: (st.marks && typeof st.marks === 'object' ? st.marks : {}) as StudentRecord['marks'],
    };
  });

  const ownerId = String(rootData.ownerId || '');
  const staff: StaffAccount[] = [];
  if (membersSnap) {
    membersSnap.docs.forEach((d) => {
      const m = d.data();
      // Exclude founding HOE from editable staff array so Staff Directory shows HOE once.
      if (m.role === 'HOE' && (d.id === ownerId || m.userId === ownerId)) return;
      const createdAtVal =
        m.createdAt instanceof Timestamp
          ? m.createdAt.toDate().toISOString()
          : typeof m.createdAt === 'string'
            ? m.createdAt
            : new Date().toISOString();
      staff.push({
        id: String(m.id || d.id),
        userId: String(m.userId || ''),
        name: String(m.name || ''),
        email: String(m.email || ''),
        phone: String(m.phone || ''),
        role: (m.role || 'TR') as Role,
        className: String(m.className || ''),
        subject: String(m.subject || ''),
        status: (m.status || 'PENDING') as StaffAccount['status'],
        createdAt: createdAtVal,
      });
    });
  }

  const auditLogs: AuditLog[] = [];
  if (auditSnap) {
    auditSnap.docs.forEach((d) => {
      const a = d.data();
      auditLogs.push({
        id: String(a.id || d.id),
        at: String(a.at || ''),
        user: String(a.user || ''),
        role: String(a.role || ''),
        action: String(a.action || ''),
        detail: String(a.detail || ''),
      });
    });
    auditLogs.sort((a, b) => a.at.localeCompare(b.at));
  }

  const profileObj = (rootData.profile || {}) as Record<string, unknown>;
  const code = String(rootData.code || schoolId);

  return normalizeSchool(
    {
      code,
      name: String(rootData.name || code),
      county: String(rootData.county || ''),
      profile: {
        name: String(profileObj.name || rootData.name || code),
        motto: String(profileObj.motto || ''),
        email: String(profileObj.email || rootData.hoeEmail || ''),
        phone: String(profileObj.phone || ''),
        county: String(profileObj.county || rootData.county || ''),
        term: String(profileObj.term || 'Term 1'),
        logo: String(profileObj.logo || ''),
      },
      hoe: {
        name: String(rootData.hoeName || 'Head of Examination'),
        email: String(rootData.hoeEmail || ''),
        phone: String(rootData.hoePhone || ''),
      },
      staff,
      parents,
      classes,
      exams,
      locked: Boolean(rootData.locked),
      subscription: rootData.subscription as SchoolData['subscription'],
      fees: {
        structures: feeStructures,
        payments: feePayments,
        mpesaEndpoint: String(rootData.mpesaEndpoint || ''),
      },
      attendance,
      payroll,
      discipline,
      books,
      onlineExams,
      homework,
      schemesOfWork,
      timetable,
      inventory,
      announcements,
      competencies,
      calendar,
      promotions,
      transfers,
      gradeReleases,
      gradingScale: (rootData.gradingScale as SchoolData['gradingScale']) || null,
      auditLogs,
      createdAt:
        rootData.createdAt instanceof Timestamp
          ? rootData.createdAt.toDate().toISOString()
          : new Date().toISOString(),
    },
    code,
  );
}

function stableJson(val: unknown): string {
  try {
    return JSON.stringify(val);
  } catch {
    return '';
  }
}

async function syncRecordCollectionDiff<T extends { id?: string; key?: string }>(
  schoolId: string,
  uid: string,
  subName: string,
  prevItems: T[],
  nextItems: T[],
  allowUpdate = true,
): Promise<void> {
  const keyOf = (item: T) => sanitizeId(String(item.id || item.key || ''), `rec_${Date.now().toString(36)}`);
  const prevMap = new Map<string, { item: T; sig: string }>();
  prevItems.forEach((it) => {
    const k = keyOf(it);
    prevMap.set(k, { item: it, sig: stableJson(stripSecretsFromRecord(it as Record<string, unknown>)) });
  });
  const nextMap = new Map<string, { item: T; sig: string }>();
  nextItems.forEach((it) => {
    const k = keyOf(it);
    nextMap.set(k, { item: it, sig: stableJson(stripSecretsFromRecord(it as Record<string, unknown>)) });
  });

  const path = `schools/${schoolId}/${subName}`;
  try {
    for (const [k, { item }] of nextMap.entries()) {
      const clean = stripSecretsFromRecord(item as Record<string, unknown>);
      const prevEntry = prevMap.get(k);
      if (!prevEntry) {
        await setDoc(doc(db, 'schools', schoolId, subName, k), {
          id: k,
          schoolId,
          payload: clean,
          createdBy: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else if (allowUpdate && prevEntry.sig !== nextMap.get(k)?.sig) {
        await updateDoc(doc(db, 'schools', schoolId, subName, k), {
          payload: clean,
          updatedAt: serverTimestamp(),
        });
      }
    }

    if (allowUpdate) {
      for (const k of prevMap.keys()) {
        if (!nextMap.has(k)) {
          await deleteDoc(doc(db, 'schools', schoolId, subName, k));
        }
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function syncSchoolDiff(
  prev: SchoolData,
  next: SchoolData,
  schoolId: string,
  uid: string,
  role: Role,
): Promise<void> {
  const manager = isManagerRole(role);
  const finance = isFinanceRole(role);
  const staff = isStaffRole(role);

  // 1. Root school doc
  if (
    manager &&
    (prev.name !== next.name ||
      prev.county !== next.county ||
      prev.locked !== next.locked ||
      prev.fees.mpesaEndpoint !== next.fees.mpesaEndpoint ||
      stableJson(prev.profile) !== stableJson(next.profile) ||
      stableJson(prev.gradingScale) !== stableJson(next.gradingScale) ||
      stableJson(prev.subscription) !== stableJson(next.subscription))
  ) {
    const safeLogo = next.profile.logo.length <= 78000 ? next.profile.logo : '';
    try {
      await updateDoc(doc(db, 'schools', schoolId), {
        name: clamp(next.name, 160),
        county: clamp(next.county, 80),
        hoeName: clamp(next.hoe.name, 120),
        hoePhone: clamp(next.hoe.phone || '', 40),
        profile: {
          name: clamp(next.profile.name, 160),
          motto: clamp(next.profile.motto, 160),
          email: clamp(next.profile.email, 160),
          phone: clamp(next.profile.phone, 40),
          county: clamp(next.profile.county, 80),
          term: clamp(next.profile.term, 32),
          logo: safeLogo,
        },
        locked: Boolean(next.locked),
        subscription: next.subscription || null,
        gradingScale: next.gradingScale || null,
        mpesaEndpoint: clamp(next.fees.mpesaEndpoint || '', 240),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `schools/${schoolId}`);
    }
  }

  // 2. Staff / members + pre-approved email invites (manager only)
  if (manager && stableJson(prev.staff) !== stableJson(next.staff)) {
    const prevStaff = new Map(prev.staff.map((s) => [s.id, s]));
    const nextStaff = new Map(next.staff.map((s) => [s.id, s]));
    for (const [rawId, st] of nextStaff.entries()) {
      const id = sanitizeId(rawId);
      const old = prevStaff.get(rawId);
      if (!old) {
        try {
          await setDoc(doc(db, 'schools', schoolId, 'members', id), {
            id,
            schoolId,
            userId: clamp(st.userId || '', 128),
            name: clamp(st.name, 120),
            email: clamp(st.email.toLowerCase(), 160),
            phone: clamp(st.phone || '', 40),
            role: st.role === 'HOE' ? 'TR' : st.role,
            className: clamp(st.className || '', 80),
            subject: clamp(st.subject || '', 80),
            status: st.status,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          if (st.role !== 'HOE' && st.email.includes('@')) {
            await upsertStaffInvite(schoolId, next.code, next.name, uid, st);
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `schools/${schoolId}/members/${id}`);
        }
      } else if (stableJson(old) !== stableJson(st)) {
        const batch = writeBatch(db);
        batch.update(doc(db, 'schools', schoolId, 'members', id), {
          name: clamp(st.name, 120),
          phone: clamp(st.phone || '', 40),
          role: st.role === 'HOE' ? 'TR' : st.role,
          className: clamp(st.className || '', 80),
          subject: clamp(st.subject || '', 80),
          status: st.status,
          updatedAt: serverTimestamp(),
        });
        if (st.userId) {
          batch.update(doc(db, 'userMemberships', st.userId, 'schools', schoolId), {
            role: st.role === 'HOE' ? 'TR' : st.role,
            status: st.status,
            className: clamp(st.className || '', 80),
            subject: clamp(st.subject || '', 80),
            schoolName: clamp(next.name, 160),
            updatedAt: serverTimestamp(),
          });
        }
        try {
          await batch.commit();
          if (st.role !== 'HOE' && st.email.includes('@')) {
            await upsertStaffInvite(schoolId, next.code, next.name, uid, st);
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `schools/${schoolId}/members/${id}`);
        }
      }
    }
    for (const [rawId, old] of prevStaff.entries()) {
      if (!nextStaff.has(rawId)) {
        const id = sanitizeId(rawId);
        try {
          await deleteDoc(doc(db, 'schools', schoolId, 'members', id));
          if (old.email && old.email.includes('@')) {
            const invId = emailInviteId(old.email);
            if (invId) {
              await deleteDoc(doc(db, 'schools', schoolId, 'invites', invId)).catch(() => undefined);
            }
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `schools/${schoolId}/members/${id}`);
        }
      }
    }
  }

  // 3. Classes (without nested students)
  if (staff) {
    const classMeta = (c: ClassStream, cn: string) => ({
      name: clamp(cn, 80),
      system: c.system,
      pathway: clamp(c.pathway || '', 60),
      subjects: c.subjects.slice(0, 40).map((s) => clamp(s, 60)),
      teacherEmail: clamp(c.teacherEmail || '', 160),
    });
    const prevCls = prev.classes;
    const nextCls = next.classes;
    for (const [cn, c] of Object.entries(nextCls)) {
      const id = sanitizeId(cn);
      const nextMeta = classMeta(c, cn);
      if (!prevCls[cn]) {
        try {
          await setDoc(doc(db, 'schools', schoolId, 'classes', id), {
            id,
            schoolId,
            ...nextMeta,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `schools/${schoolId}/classes/${id}`);
        }
      } else if (stableJson(classMeta(prevCls[cn], cn)) !== stableJson(nextMeta)) {
        try {
          await updateDoc(doc(db, 'schools', schoolId, 'classes', id), {
            ...nextMeta,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `schools/${schoolId}/classes/${id}`);
        }
      }
    }
    for (const cn of Object.keys(prevCls)) {
      if (!nextCls[cn]) {
        const id = sanitizeId(cn);
        try {
          await deleteDoc(doc(db, 'schools', schoolId, 'classes', id));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `schools/${schoolId}/classes/${id}`);
        }
      }
    }

    // 4. Students (flat subcollection keyed by sanitized ADM)
    const flattenStudents = (s: SchoolData) => {
      const map = new Map<string, StudentRecord>();
      Object.entries(s.classes).forEach(([cn, cls]) => {
        Object.values(cls.students).forEach((st) => {
          map.set(st.adm, { ...st, className: cn });
        });
      });
      return map;
    };
    const prevStudents = flattenStudents(prev);
    const nextStudents = flattenStudents(next);
    for (const [adm, st] of nextStudents.entries()) {
      const id = sanitizeId(adm);
      const old = prevStudents.get(adm);
      const cleanMarks = sanitizeMarks(st.marks);
      if (!old) {
        try {
          await setDoc(doc(db, 'schools', schoolId, 'students', id), {
            id,
            schoolId,
            adm: clamp(adm, 40),
            name: clamp(st.name, 120),
            className: clamp(st.className, 80),
            parentPhone: clamp(st.parentPhone || '', 40),
            assessmentNumber: clamp(st.assessmentNumber || '', 40),
            pathway: clamp(st.pathway || '', 60),
            stream: clamp(st.stream || '', 40),
            marks: cleanMarks,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `schools/${schoolId}/students/${id}`);
        }
      } else {
        const profileChanged =
          old.name !== st.name ||
          old.className !== st.className ||
          (old.parentPhone || '') !== (st.parentPhone || '') ||
          (old.assessmentNumber || '') !== (st.assessmentNumber || '') ||
          (old.pathway || '') !== (st.pathway || '') ||
          (old.stream || '') !== (st.stream || '');
        const marksChanged = stableJson(old.marks || {}) !== stableJson(st.marks || {});
        if (profileChanged || marksChanged) {
          const patch: Record<string, unknown> = { updatedAt: serverTimestamp() };
          if (profileChanged) {
            patch.name = clamp(st.name, 120);
            patch.className = clamp(st.className, 80);
            patch.parentPhone = clamp(st.parentPhone || '', 40);
            patch.assessmentNumber = clamp(st.assessmentNumber || '', 40);
            patch.pathway = clamp(st.pathway || '', 60);
            patch.stream = clamp(st.stream || '', 40);
          }
          if (marksChanged) {
            patch.marks = cleanMarks;
          }
          try {
            await updateDoc(doc(db, 'schools', schoolId, 'students', id), patch);
          } catch (err) {
            handleFirestoreError(err, OperationType.UPDATE, `schools/${schoolId}/students/${id}`);
          }
        }
      }
    }
    for (const adm of prevStudents.keys()) {
      if (!nextStudents.has(adm)) {
        const id = sanitizeId(adm);
        try {
          await deleteDoc(doc(db, 'schools', schoolId, 'students', id));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `schools/${schoolId}/students/${id}`);
        }
      }
    }
  }

  // 5. Typed subcollections (only touch collections that actually changed!)
  const tasks: Promise<void>[] = [];
  if (staff && stableJson(prev.exams) !== stableJson(next.exams)) {
    tasks.push(syncRecordCollectionDiff(schoolId, uid, 'exams', prev.exams, next.exams));
  }
  if (finance && stableJson(prev.fees.structures) !== stableJson(next.fees.structures)) {
    tasks.push(syncRecordCollectionDiff(schoolId, uid, 'feeStructures', prev.fees.structures, next.fees.structures));
  }
  if (finance && stableJson(prev.fees.payments) !== stableJson(next.fees.payments)) {
    tasks.push(syncRecordCollectionDiff(schoolId, uid, 'feePayments', prev.fees.payments, next.fees.payments));
  }
  if (staff && stableJson(prev.attendance) !== stableJson(next.attendance)) {
    tasks.push(syncRecordCollectionDiff(schoolId, uid, 'attendance', prev.attendance, next.attendance));
  }
  if (finance && stableJson(prev.payroll) !== stableJson(next.payroll)) {
    tasks.push(syncRecordCollectionDiff(schoolId, uid, 'payroll', prev.payroll, next.payroll));
  }
  if (staff && stableJson(prev.discipline) !== stableJson(next.discipline)) {
    tasks.push(syncRecordCollectionDiff(schoolId, uid, 'discipline', prev.discipline, next.discipline));
  }
  if (staff && stableJson(prev.books) !== stableJson(next.books)) {
    tasks.push(syncRecordCollectionDiff(schoolId, uid, 'books', prev.books, next.books));
  }
  if (stableJson(prev.onlineExams) !== stableJson(next.onlineExams)) {
    tasks.push(syncRecordCollectionDiff(schoolId, uid, 'onlineExams', prev.onlineExams, next.onlineExams));
  }
  if (stableJson(prev.homework) !== stableJson(next.homework)) {
    tasks.push(syncRecordCollectionDiff(schoolId, uid, 'homework', prev.homework, next.homework));
  }
  if (staff && stableJson(prev.schemesOfWork) !== stableJson(next.schemesOfWork)) {
    tasks.push(syncRecordCollectionDiff(schoolId, uid, 'schemes', prev.schemesOfWork, next.schemesOfWork));
  }
  if (staff && stableJson(prev.timetable) !== stableJson(next.timetable)) {
    tasks.push(syncRecordCollectionDiff(schoolId, uid, 'timetable', prev.timetable, next.timetable));
  }
  if (staff && stableJson(prev.inventory) !== stableJson(next.inventory)) {
    tasks.push(syncRecordCollectionDiff(schoolId, uid, 'inventory', prev.inventory, next.inventory));
  }
  if (staff && stableJson(prev.announcements) !== stableJson(next.announcements)) {
    tasks.push(syncRecordCollectionDiff(schoolId, uid, 'announcements', prev.announcements, next.announcements));
  }
  if (staff && stableJson(prev.competencies) !== stableJson(next.competencies)) {
    tasks.push(syncRecordCollectionDiff(schoolId, uid, 'competencies', prev.competencies, next.competencies));
  }
  if (staff && stableJson(prev.calendar) !== stableJson(next.calendar)) {
    tasks.push(syncRecordCollectionDiff(schoolId, uid, 'calendar', prev.calendar, next.calendar));
  }
  if (staff && stableJson(prev.promotions) !== stableJson(next.promotions)) {
    tasks.push(syncRecordCollectionDiff(schoolId, uid, 'promotions', prev.promotions, next.promotions, false));
  }
  if (staff && stableJson(prev.transfers) !== stableJson(next.transfers)) {
    tasks.push(syncRecordCollectionDiff(schoolId, uid, 'transfers', prev.transfers, next.transfers));
  }
  if (isReleaseRole(role) && stableJson(prev.gradeReleases) !== stableJson(next.gradeReleases)) {
    tasks.push(syncRecordCollectionDiff(schoolId, uid, 'gradeReleases', prev.gradeReleases, next.gradeReleases));
  }
  if (manager && stableJson(prev.parents) !== stableJson(next.parents)) {
    tasks.push(syncRecordCollectionDiff(schoolId, uid, 'parents', prev.parents, next.parents));
  }

  // 6. Append-only audit logs (only new entries!)
  if (next.auditLogs.length > prev.auditLogs.length) {
    const prevIds = new Set(prev.auditLogs.map((a) => a.id));
    const added = next.auditLogs.filter((a) => !prevIds.has(a.id)).slice(-10);
    for (const entry of added) {
      const id = sanitizeId(entry.id);
      tasks.push(
        setDoc(doc(db, 'schools', schoolId, 'auditLogs', id), {
          id,
          schoolId,
          at: clamp(entry.at, 64),
          user: clamp(entry.user, 160),
          role: clamp(entry.role, 32),
          action: clamp(entry.action || 'Action', 120),
          detail: clamp(entry.detail || '', 240),
          createdBy: uid,
          createdAt: serverTimestamp(),
        }).catch((err) => handleFirestoreError(err, OperationType.CREATE, `schools/${schoolId}/auditLogs/${id}`)),
      );
    }
  }

  await Promise.all(tasks);
}

/**
 * Security Rules Verification Spec for Kirwa Analytics.
 * Run against Firebase Emulator Suite with @firebase/rules-unit-testing
 * to assert all "Dirty Dozen" attack payloads return PERMISSION_DENIED.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: { uid: string; email?: string; email_verified?: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Self-Assigned HOE on existing school join',
    operation: 'create',
    path: 'schools/KIRWA_6344/members/attacker1',
    auth: { uid: 'attacker1', email: 'a@example.com', email_verified: true },
    payload: {
      id: 'attacker1',
      schoolId: 'KIRWA_6344',
      userId: 'attacker1',
      name: 'Attacker',
      email: 'a@example.com',
      phone: '',
      role: 'HOE',
      className: '',
      subject: '',
      status: 'APPROVED',
      createdAt: 'SERVER_TIMESTAMP',
      updatedAt: 'SERVER_TIMESTAMP',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Shadow field injection on school create',
    operation: 'create',
    path: 'schools/NEW_SCH',
    auth: { uid: 'owner1', email: 'o@example.com', email_verified: true },
    payload: {
      schoolId: 'NEW_SCH',
      code: 'NEW-SCH',
      name: 'New School',
      county: '',
      ownerId: 'owner1',
      hoeName: 'Owner',
      hoeEmail: 'o@example.com',
      hoePhone: '',
      profile: {},
      locked: false,
      mpesaEndpoint: '',
      isVerified: true,
      createdAt: 'SERVER_TIMESTAMP',
      updatedAt: 'SERVER_TIMESTAMP',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Email spoofing with email_verified false',
    operation: 'get',
    path: 'users/victim_uid',
    auth: { uid: 'spoof1', email: 'emmanuel.cheborge.2026@gmail.com', email_verified: false },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Cross-tenant PII read on members',
    operation: 'get',
    path: 'schools/SCHOOL_B/members/otherUid',
    auth: { uid: 'school_a_teacher', email: 't@a.ac.ke', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Blanket list scraping on schoolCodes',
    operation: 'list',
    path: 'schoolCodes',
    auth: { uid: 'user1', email: 'u@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'ID poisoning with oversized invalid path ID',
    operation: 'create',
    path: `schools/SCHOOL_A/students/${'x'.repeat(150)}`,
    auth: { uid: 'mgr1', email: 'm@a.ac.ke', email_verified: true },
    payload: { name: 'Bad ID' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Owner reassignment on school update',
    operation: 'update',
    path: 'schools/SCHOOL_A',
    auth: { uid: 'mgr1', email: 'm@a.ac.ke', email_verified: true },
    payload: { ownerId: 'attacker1', updatedAt: 'SERVER_TIMESTAMP' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Client-forged past timestamp on audit log',
    operation: 'create',
    path: 'schools/SCHOOL_A/auditLogs/aud_1',
    auth: { uid: 'mgr1', email: 'm@a.ac.ke', email_verified: true },
    payload: {
      id: 'aud_1',
      schoolId: 'SCHOOL_A',
      at: '2020-01-01T00:00:00.000Z',
      user: 'm@a.ac.ke',
      role: 'HOE',
      action: 'Test',
      detail: '',
      createdBy: 'mgr1',
      createdAt: '2020-01-01T00:00:00.000Z',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Audit log deletion by approved staff',
    operation: 'delete',
    path: 'schools/SCHOOL_A/auditLogs/aud_1',
    auth: { uid: 'mgr1', email: 'm@a.ac.ke', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Teacher reading payroll records',
    operation: 'list',
    path: 'schools/SCHOOL_A/payroll',
    auth: { uid: 'teacher1', email: 'tr@a.ac.ke', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Value poisoning on school locked field',
    operation: 'update',
    path: 'schools/SCHOOL_A',
    auth: { uid: 'mgr1', email: 'm@a.ac.ke', email_verified: true },
    payload: { locked: 'yes', updatedAt: 'SERVER_TIMESTAMP' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Pending member listing students',
    operation: 'list',
    path: 'schools/SCHOOL_A/students',
    auth: { uid: 'pending1', email: 'p@a.ac.ke', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
];

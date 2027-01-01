import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import https from 'node:https';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import { GoogleGenAI } from '@google/genai';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

interface ChatTurn {
  role: 'user' | 'assistant';
  text: string;
}

interface MeetParticipant {
  id: string;
  name: string;
  role: string;
  muted: boolean;
  videoOff: boolean;
  handRaised: boolean;
  screenSharing: boolean;
  speaking: boolean;
  joinedAt: string;
  ws: WebSocket;
}

interface MeetChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderRole: string;
  text: string;
  at: string;
}

interface MeetRoom {
  code: string;
  schoolCode: string;
  title: string;
  hostId: string | null;
  hostName: string;
  locked: boolean;
  createdAt: string;
  participants: Map<string, MeetParticipant>;
  messages: MeetChatMessage[];
  cleanupTimer?: ReturnType<typeof setTimeout>;
}

const meetRooms = new Map<string, MeetRoom>();

function generateMeetCode(): string {
  const letters = 'abcdefghjkmnpqrstuvwxyz';
  const seg = (len: number) =>
    Array.from({ length: len }, () => letters[crypto.randomInt(0, letters.length)]).join('');
  return `${seg(3)}-${seg(4)}-${seg(3)}`;
}

function normalizeMeetCode(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  const urlMatch = trimmed.match(/[?&]meet=([a-z0-9-]+)/i);
  const candidate = urlMatch ? urlMatch[1] : trimmed;
  return candidate.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 32);
}

function serializeParticipant(p: MeetParticipant) {
  return {
    id: p.id,
    name: p.name,
    role: p.role,
    muted: p.muted,
    videoOff: p.videoOff,
    handRaised: p.handRaised,
    screenSharing: p.screenSharing,
    speaking: p.speaking,
    joinedAt: p.joinedAt,
  };
}

function sendWs(ws: WebSocket, payload: Record<string, unknown>) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastRoom(room: MeetRoom, payload: Record<string, unknown>, excludeId?: string) {
  const encoded = JSON.stringify(payload);
  room.participants.forEach((p) => {
    if (p.id === excludeId) return;
    if (p.ws.readyState === WebSocket.OPEN) {
      p.ws.send(encoded);
    }
  });
}

function scheduleRoomCleanup(room: MeetRoom) {
  if (room.cleanupTimer) clearTimeout(room.cleanupTimer);
  if (room.participants.size > 0) return;
  room.cleanupTimer = setTimeout(() => {
    if (room.participants.size === 0) {
      meetRooms.delete(room.code);
    }
  }, 15 * 60 * 1000);
}

interface RawBodyRequest extends express.Request {
  rawBody?: Buffer;
}

const app = express();
app.use(
  express.json({
    limit: '1mb',
    verify: (req, _res, buf) => {
      (req as RawBodyRequest).rawBody = Buffer.from(buf);
    },
  }),
);

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/api/kirwa-meet/rooms', (req, res) => {
  const schoolCode = String(req.query.schoolCode || '').trim().toUpperCase();
  const list = Array.from(meetRooms.values())
    .filter((r) => !schoolCode || r.schoolCode === schoolCode)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((r) => ({
      code: r.code,
      schoolCode: r.schoolCode,
      title: r.title,
      hostName: r.hostName,
      locked: r.locked,
      participantCount: r.participants.size,
      createdAt: r.createdAt,
    }));
  res.json({ rooms: list });
});

app.post('/api/kirwa-meet/rooms', (req, res) => {
  const body = req.body as {
    title?: unknown;
    schoolCode?: unknown;
    hostName?: unknown;
  };
  let code = generateMeetCode();
  while (meetRooms.has(code)) {
    code = generateMeetCode();
  }
  const schoolCode = String(body?.schoolCode || 'SCHOOL').trim().toUpperCase().slice(0, 24);
  const title =
    typeof body?.title === 'string' && body.title.trim()
      ? body.title.trim().slice(0, 80)
      : 'Kirwa Meet Session';
  const hostName =
    typeof body?.hostName === 'string' && body.hostName.trim()
      ? body.hostName.trim().slice(0, 80)
      : 'Host';

  const room: MeetRoom = {
    code,
    schoolCode,
    title,
    hostId: null,
    hostName,
    locked: false,
    createdAt: new Date().toISOString(),
    participants: new Map(),
    messages: [],
  };
  meetRooms.set(code, room);
  scheduleRoomCleanup(room);

  res.status(201).json({
    room: {
      code: room.code,
      schoolCode: room.schoolCode,
      title: room.title,
      hostName: room.hostName,
      locked: room.locked,
      participantCount: 0,
      createdAt: room.createdAt,
    },
  });
});

const GEMINI_MODEL = 'gemini-3.5-flash-lite';

app.get('/api/kirwa-ai/status', (_req, res) => {
  const geminiConfigured = Boolean(process.env.GEMINI_API_KEY?.trim());
  res.json({
    geminiConfigured,
    defaultEngine: 'gemini',
    geminiModel: GEMINI_MODEL,
  });
});

app.post('/api/kirwa-ai/chat', async (req, res) => {
  try {
    const body = req.body as {
      messages?: unknown;
      schoolContext?: unknown;
      userName?: unknown;
      userRole?: unknown;
    };

    const rawMessages = Array.isArray(body?.messages) ? body.messages : [];
    const messages: ChatTurn[] = rawMessages
      .filter(
        (m): m is ChatTurn =>
          Boolean(m) &&
          typeof m === 'object' &&
          ((m as ChatTurn).role === 'user' || (m as ChatTurn).role === 'assistant') &&
          typeof (m as ChatTurn).text === 'string' &&
          (m as ChatTurn).text.trim().length > 0,
      )
      .slice(-10)
      .map((m) => ({
        role: m.role,
        text: m.text.trim().slice(0, 4000),
      }));

    if (messages.length === 0 || messages[messages.length - 1].role !== 'user') {
      res.status(400).json({ error: 'Please enter a message to send to Kirwa AI.' });
      return;
    }

    const schoolContext =
      typeof body?.schoolContext === 'string' ? body.schoolContext.slice(0, 36000) : '';
    const userName = typeof body?.userName === 'string' ? body.userName.slice(0, 120) : 'User';
    const userRole = typeof body?.userRole === 'string' ? body.userRole.slice(0, 60) : 'Staff';

    const systemInstruction = [
      'You are Kirwa AI, a smart, friendly, and fast assistant built inside Kirwa Analytics.',
      `You are chatting with ${userName} (${userRole}).`,
      'You have full live visibility into this user’s accessible school account records (profile, staff, classes, streams, learners, marks, exams, official releases, fees, attendance, payroll, discipline, library, online exams, homework, schemes of work, competencies, timetable, inventory, announcements, calendar, promotions, transfers, grading scale, and audit logs) provided below.',
      'Rules:',
      '- Understand natural, everyday school questions and follow-up conversations in English or Swahili effortlessly.',
      '- For casual greetings (like "Hey" or "Hi"), respond warmly and briefly in 1-2 sentences like a crisp chat app.',
      '- For questions about the school account, answer accurately using ONLY the live records below. If a specific item is not recorded or empty, say so plainly—never invent numbers or names.',
      '- STRICT CURRICULUM SEPARATION: Never combine or mix 8-4-4 and CBC/CBE statistics, means, or grade distributions together. Always keep them separate.',
      '- When listing or comparing figures, keep formatting super clean with short headings, bullet points, or compact markdown tables.',
      '- You also excel at Kenyan CBC/CBE and 8-4-4 lesson plans, rubrics, parent SMS/WhatsApp notices, closing speeches, and general educator support.',
      schoolContext ? `\nLive School Account Data:\n${schoolContext}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    if (!process.env.GEMINI_API_KEY?.trim()) {
      res.status(503).json({
        error:
          'Kirwa AI is not configured yet. Please add GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    const inputSteps = messages.map((m) =>
      m.role === 'user'
        ? {
            type: 'user_input' as const,
            content: [{ type: 'text' as const, text: m.text }],
          }
        : {
            type: 'model_output' as const,
            content: [{ type: 'text' as const, text: m.text }],
          },
    );

    const stream = await ai.interactions.create({
      model: GEMINI_MODEL,
      input: inputSteps,
      system_instruction: systemInstruction,
      generation_config: { thinking_level: 'minimal' },
      stream: true,
      store: false,
    });

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    res.write(`data: ${JSON.stringify({ meta: { engine: 'gemini', model: GEMINI_MODEL } })}\n\n`);

    let sentAny = false;
    for await (const event of stream) {
      if (event.event_type === 'step.delta' && event.delta.type === 'text' && event.delta.text) {
        sentAny = true;
        res.write(`data: ${JSON.stringify({ delta: event.delta.text })}\n\n`);
      }
    }

    if (!sentAny) {
      res.write(`data: ${JSON.stringify({ error: 'Kirwa AI returned an empty response. Please try again.' })}\n\n`);
    }
    res.write('data: [DONE]\n\n');
    res.end();
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : 'Unexpected server error.';
    const statusMatch = rawMsg.match(/\b(400|401|403|404|429|500|503)\b/);
    const statusCode = statusMatch ? Number(statusMatch[1]) : 500;
    let userMessage = rawMsg;

    if (/API_KEY_INVALID|PERMISSION_DENIED|401|403/i.test(rawMsg)) {
      userMessage =
        'Unable to reach Kirwa AI with the current key. Please verify your API key in Settings > Secrets.';
    } else if (/RESOURCE_EXHAUSTED|429|quota/i.test(rawMsg)) {
      userMessage =
        'Kirwa AI has reached its current rate or quota limit. Please try again shortly or check Settings > Secrets.';
    }

    if (!res.headersSent) {
      res.status(statusCode >= 400 && statusCode < 600 ? statusCode : 500).json({ error: userMessage });
    } else {
      res.write(`data: ${JSON.stringify({ error: userMessage })}\n\n`);
      res.write('data: [DONE]\n\n');
      res.end();
    }
  }
});

const EXAM_ALLOWED_ROLES = new Set(['HOE', 'HOS', 'PRINCIPAL', 'DEPUTY', 'HOD', 'CT', 'TR']);

function extractJsonObject(raw: string): Record<string, unknown> {
  const trimmed = raw.trim();
  const unfenced = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(unfenced) as Record<string, unknown>;
  } catch {
    const start = unfenced.indexOf('{');
    const end = unfenced.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(unfenced.slice(start, end + 1)) as Record<string, unknown>;
    }
    throw new Error('Could not parse generated exam JSON.');
  }
}

const EXAM_SETTER_FEE_KES = 2;
const EXAM_PAYMENTS_FILE = path.join(__dirname, '.kirwa-exam-payments.json');

type ExamPaymentStatus = 'pending' | 'paid' | 'generating' | 'consumed' | 'failed';

interface ExamPaymentRecord {
  checkoutRequestId: string;
  provider?: 'paystack' | 'daraja';
  phone: string;
  amount: number;
  status: ExamPaymentStatus;
  receipt?: string;
  resultDesc?: string;
  schoolCode?: string;
  userEmail?: string;
  createdAt: string;
  updatedAt: string;
  consumedAt?: string;
  lastQueriedAt?: number;
}

const examPayments = new Map<string, ExamPaymentRecord>();

function loadExamPayments() {
  try {
    if (!fs.existsSync(EXAM_PAYMENTS_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(EXAM_PAYMENTS_FILE, 'utf8')) as ExamPaymentRecord[];
    if (Array.isArray(raw)) {
      raw.forEach((rec) => {
        if (rec?.checkoutRequestId) {
          // Recover any interrupted generating state back to paid so user never loses credit
          if (rec.status === 'generating') rec.status = 'paid';
          examPayments.set(rec.checkoutRequestId, rec);
        }
      });
    }
  } catch {
    // ignore corrupt cache file
  }
}

function saveExamPayments() {
  try {
    const arr = Array.from(examPayments.values()).slice(-500);
    fs.writeFileSync(EXAM_PAYMENTS_FILE, JSON.stringify(arr, null, 2), 'utf8');
  } catch {
    // ignore write failure
  }
}

loadExamPayments();

let darajaTokenCache: { token: string; expiresAt: number; env: string } | null = null;
let darajaTokenInFlight: Promise<string> | null = null;

// Persistent Keep-Alive agent keeps DNS/TCP/TLS sockets warm to Safaricom Daraja
const darajaAgent = new https.Agent({
  keepAlive: true,
  keepAliveMsecs: 30000,
  maxSockets: 10,
  maxFreeSockets: 4,
});

function darajaRequest(
  urlStr: string,
  opts: { method?: 'GET' | 'POST'; headers?: Record<string, string>; body?: string; timeoutMs?: number } = {},
): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const bodyBuf = opts.body ? Buffer.from(opts.body, 'utf8') : undefined;
    const headers: Record<string, string> = {
      Connection: 'keep-alive',
      ...(opts.headers || {}),
    };
    if (bodyBuf) {
      headers['Content-Length'] = String(bodyBuf.byteLength);
    }

    const req = https.request(
      {
        protocol: u.protocol,
        hostname: u.hostname,
        port: u.port || 443,
        path: `${u.pathname}${u.search}`,
        method: opts.method || 'GET',
        headers,
        agent: darajaAgent,
        timeout: opts.timeoutMs ?? 10000,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
        res.on('end', () => {
          resolve({
            status: res.statusCode || 0,
            text: Buffer.concat(chunks).toString('utf8'),
          });
        });
      },
    );
    req.on('timeout', () => {
      req.destroy(new Error('Safaricom Daraja request timed out. Please retry.'));
    });
    req.on('error', reject);
    if (bodyBuf) req.write(bodyBuf);
    req.end();
  });
}

function getDarajaConfig() {
  const key = process.env.MPESA_CONSUMER_KEY?.trim() || '';
  const secret = process.env.MPESA_CONSUMER_SECRET?.trim() || '';
  const shortcode = process.env.MPESA_SHORTCODE?.trim() || '';
  const passkey = process.env.MPESA_PASSKEY?.trim() || '';
  const callbackUrl = process.env.MPESA_CALLBACK_URL?.trim() || '';
  const env = (process.env.MPESA_ENV || 'sandbox').trim().toLowerCase();
  const baseUrl =
    env === 'production' ? 'https://api.safaricom.co.ke' : 'https://sandbox.safaricom.co.ke';
  const configured = Boolean(key && secret && shortcode && passkey && callbackUrl);
  return { key, secret, shortcode, passkey, callbackUrl, env, baseUrl, configured };
}

function normalizeKenyaPhoneNumber(raw: unknown): string {
  const digits = String(raw || '').replace(/\D+/g, '');
  if (digits.startsWith('254')) return digits;
  if (digits.startsWith('0')) return `254${digits.slice(1)}`;
  if (digits.startsWith('7') || digits.startsWith('1')) return `254${digits}`;
  return '';
}

function formatMpesaTimestamp(date = new Date()): string {
  // Safaricom Daraja expects East Africa Time (UTC+3)
  const eat = new Date(date.getTime() + 3 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${eat.getUTCFullYear()}${pad(eat.getUTCMonth() + 1)}${pad(eat.getUTCDate())}${pad(eat.getUTCHours())}${pad(eat.getUTCMinutes())}${pad(eat.getUTCSeconds())}`;
}

async function fetchDarajaToken(forceRefresh = false): Promise<string> {
  const cfg = getDarajaConfig();
  if (
    !forceRefresh &&
    darajaTokenCache &&
    darajaTokenCache.env === cfg.env &&
    Date.now() < darajaTokenCache.expiresAt
  ) {
    return darajaTokenCache.token;
  }
  if (!forceRefresh && darajaTokenInFlight) {
    return darajaTokenInFlight;
  }

  const reqPromise = (async () => {
    const authRes = await darajaRequest(
      `${cfg.baseUrl}/oauth/v1/generate?grant_type=client_credentials`,
      {
        headers: {
          Authorization: `Basic ${Buffer.from(`${cfg.key}:${cfg.secret}`).toString('base64')}`,
        },
        timeoutMs: 8000,
      },
    );
    if (authRes.status < 200 || authRes.status >= 300) {
      throw new Error('Failed to authenticate with Safaricom M-Pesa Daraja.');
    }
    const tokenData = JSON.parse(authRes.text || '{}') as {
      access_token?: string;
      expires_in?: string;
    };
    if (!tokenData.access_token) {
      throw new Error('Safaricom Daraja returned an empty access token.');
    }
    const ttlSec = Math.max(60, Number(tokenData.expires_in) || 3500);
    darajaTokenCache = {
      token: tokenData.access_token,
      expiresAt: Date.now() + (ttlSec - 90) * 1000,
      env: cfg.env,
    };
    return tokenData.access_token;
  })();

  darajaTokenInFlight = reqPromise;
  try {
    return await reqPromise;
  } finally {
    if (darajaTokenInFlight === reqPromise) {
      darajaTokenInFlight = null;
    }
  }
}

async function prewarmDarajaConnection(): Promise<boolean> {
  const cfg = getDarajaConfig();
  if (!cfg.configured) return false;
  try {
    await fetchDarajaToken(false);
    return true;
  } catch {
    return false;
  }
}

async function sendDarajaStkPush(opts: {
  phone: string;
  amount: number;
  accountRef: string;
  description: string;
}) {
  const cfg = getDarajaConfig();
  if (!cfg.configured) {
    throw new Error('NOT_CONFIGURED');
  }

  const startedAt = Date.now();
  const dispatch = async (token: string) => {
    const timestamp = formatMpesaTimestamp();
    const password = Buffer.from(`${cfg.shortcode}${cfg.passkey}${timestamp}`).toString('base64');
    return darajaRequest(`${cfg.baseUrl}/mpesa/stkpush/v1/processrequest`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        BusinessShortCode: cfg.shortcode,
        Password: password,
        Timestamp: timestamp,
        TransactionType: 'CustomerPayBillOnline',
        Amount: opts.amount,
        PartyA: opts.phone,
        PartyB: cfg.shortcode,
        PhoneNumber: opts.phone,
        CallBackURL: cfg.callbackUrl,
        AccountReference: opts.accountRef,
        TransactionDesc: opts.description,
      }),
      timeoutMs: 10000,
    });
  };

  let token = await fetchDarajaToken();
  let stkRes = await dispatch(token);

  // If cached token was invalidated early, refresh once and retry immediately
  if (stkRes.status === 401) {
    token = await fetchDarajaToken(true);
    stkRes = await dispatch(token);
  }

  let stkJson: {
    ResponseCode?: string;
    CheckoutRequestID?: string;
    CustomerMessage?: string;
    errorMessage?: string;
  } = {};
  try {
    stkJson = JSON.parse(stkRes.text || '{}');
  } catch {
    // non-JSON response handled below
  }

  if (stkRes.status < 200 || stkRes.status >= 300 || stkJson.ResponseCode !== '0' || !stkJson.CheckoutRequestID) {
    throw new Error(stkJson.errorMessage || stkJson.CustomerMessage || 'M-Pesa STK prompt failed.');
  }
  return {
    checkoutRequestId: stkJson.CheckoutRequestID,
    customerMessage: stkJson.CustomerMessage || 'STK Push sent to phone. Enter M-Pesa PIN to complete.',
    env: cfg.env,
    dispatchMs: Date.now() - startedAt,
  };
}

async function queryDarajaStkStatus(checkoutRequestId: string): Promise<{
  state: 'pending' | 'paid' | 'failed';
  resultDesc?: string;
}> {
  const cfg = getDarajaConfig();
  if (!cfg.configured) return { state: 'pending' };
  const token = await fetchDarajaToken();
  const timestamp = formatMpesaTimestamp();
  const password = Buffer.from(`${cfg.shortcode}${cfg.passkey}${timestamp}`).toString('base64');

  const qRes = await darajaRequest(`${cfg.baseUrl}/mpesa/stkpushquery/v1/query`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      BusinessShortCode: cfg.shortcode,
      Password: password,
      Timestamp: timestamp,
      CheckoutRequestID: checkoutRequestId,
    }),
    timeoutMs: 6000,
  });

  let qJson: {
    ResponseCode?: string;
    ResultCode?: string | number;
    ResultDesc?: string;
    errorCode?: string;
    errorMessage?: string;
  } = {};
  try {
    qJson = JSON.parse(qRes.text || '{}');
  } catch {
    return { state: 'pending' };
  }

  if (qJson.errorCode === '500.001.1001' || qJson.errorMessage?.toLowerCase().includes('being processed')) {
    return { state: 'pending', resultDesc: qJson.errorMessage || 'Waiting for M-Pesa PIN confirmation...' };
  }
  if (qRes.status < 200 || qRes.status >= 300) {
    return { state: 'pending', resultDesc: qJson.errorMessage };
  }
  const code = String(qJson.ResultCode ?? '');
  if (code === '0') {
    return { state: 'paid', resultDesc: qJson.ResultDesc || 'Payment confirmed.' };
  }
  if (code === '' || code === '1037' || code === '4999') {
    return { state: 'pending', resultDesc: qJson.ResultDesc || 'Waiting for confirmation...' };
  }
  return { state: 'failed', resultDesc: qJson.ResultDesc || 'Payment was not completed.' };
}

const TEACHER_EXAM_ROLES = new Set(['HOE', 'HOS', 'PRINCIPAL', 'DEPUTY', 'HOD', 'CT', 'TR']);

app.post('/api/exam-setter/pay', async (req, res) => {
  try {
    const body = req.body as {
      userRole?: unknown;
      phone?: unknown;
      schoolCode?: unknown;
      userEmail?: unknown;
    };
    const role = String(body?.userRole || '').toUpperCase();
    if (!TEACHER_EXAM_ROLES.has(role)) {
      res.status(403).json({ error: 'Only teachers and academic staff can purchase exam papers.' });
      return;
    }

    const phone = normalizeKenyaPhoneNumber(body?.phone);
    if (!/^254(7|1)\d{8}$/.test(phone)) {
      res.status(400).json({ error: 'Enter a valid Safaricom phone number (e.g. 0712345678).' });
      return;
    }

    const result = await sendDarajaStkPush({
      phone,
      amount: EXAM_SETTER_FEE_KES,
      accountRef: 'EXAMSETTER',
      description: 'AI Exam Paper',
    });

    const nowIso = new Date().toISOString();
    const record: ExamPaymentRecord = {
      checkoutRequestId: result.checkoutRequestId,
      provider: 'daraja',
      phone,
      amount: EXAM_SETTER_FEE_KES,
      status: 'pending',
      schoolCode: String(body?.schoolCode || '').slice(0, 32),
      userEmail: String(body?.userEmail || '').slice(0, 120),
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    examPayments.set(record.checkoutRequestId, record);
    saveExamPayments();

    res.json({
      ok: true,
      checkoutRequestId: record.checkoutRequestId,
      amount: EXAM_SETTER_FEE_KES,
      env: result.env,
      dispatchMs: result.dispatchMs,
      customerMessage: result.customerMessage,
    });
  } catch (err) {
    if (err instanceof Error && err.message === 'NOT_CONFIGURED') {
      res.status(503).json({
        error:
          'M-Pesa Daraja is not configured yet. Add MPESA_* credentials in Settings > Secrets first.',
      });
      return;
    }
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Could not initiate M-Pesa payment.',
    });
  }
});

async function verifyAndUpdatePaystackExamPayment(record: ExamPaymentRecord): Promise<void> {
  const cfg = getPaystackConfig();
  if (!cfg.configured) return;
  const { status: httpStatus, data } = await paystackRequest(
    'GET',
    `/transaction/verify/${encodeURIComponent(record.checkoutRequestId)}`,
    cfg.key,
  );
  if (httpStatus < 200 || httpStatus >= 300 || data.status !== true) return;
  const tx = (data.data || {}) as Record<string, unknown>;
  const txStatus = String(tx.status || '').toLowerCase();
  const amountMinor = Number(tx.amount || 0);
  const currency = String(tx.currency || 'KES').toUpperCase();
  if (txStatus === 'success' && currency === 'KES' && amountMinor >= record.amount * 100) {
    record.status = 'paid';
    record.receipt = String(tx.receipt_number || tx.reference || record.checkoutRequestId);
    record.resultDesc = `KSh ${record.amount} payment confirmed via Paystack (${String(tx.channel || 'payment')}).`;
    record.updatedAt = new Date().toISOString();
    saveExamPayments();
  } else if (txStatus === 'failed') {
    record.status = 'failed';
    record.resultDesc = String(tx.gateway_response || 'Payment failed. Please try again.');
    record.updatedAt = new Date().toISOString();
    saveExamPayments();
  } else if (txStatus === 'abandoned' || txStatus === 'ongoing' || txStatus === 'pending' || txStatus === 'pay_offline') {
    record.resultDesc = String(
      tx.display_text ||
        (txStatus === 'abandoned'
          ? `Waiting for you to complete the KSh ${record.amount} payment on Paystack…`
          : tx.gateway_response || 'Waiting for payment confirmation…'),
    );
  }
}

app.post('/api/exam-setter/pay-paystack', async (req, res) => {
  try {
    const cfg = getPaystackConfig();
    if (!cfg.configured) {
      res.status(503).json({
        error: 'Paystack is not configured yet. Add PAYSTACK_SECRET_KEY in Settings > Secrets.',
      });
      return;
    }

    const body = (req.body || {}) as {
      userRole?: unknown;
      method?: unknown;
      amount?: unknown;
      phone?: unknown;
      schoolCode?: unknown;
      userEmail?: unknown;
    };
    const role = String(body.userRole || '').toUpperCase().trim();
    if (!TEACHER_EXAM_ROLES.has(role)) {
      res.status(403).json({ error: 'Only teachers and academic staff can purchase exam papers.' });
      return;
    }

    const requestedAmount = Number(body.amount);
    const amountKes = Number.isFinite(requestedAmount) && requestedAmount >= 1
      ? Math.min(100000, Math.round(requestedAmount))
      : EXAM_SETTER_FEE_KES;

    const method = body.method === 'checkout' ? 'checkout' : 'mpesa';
    const email = safePaystackEmail(body.userEmail);
    const schoolCode = String(body.schoolCode || '')
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 32);
    const reference = `KIRWA-EX-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
    const nowIso = new Date().toISOString();

    if (method === 'mpesa') {
      const phone = normalizePaystackKenyaPhone(body.phone);
      if (!phone) {
        res.status(400).json({ error: 'Enter a valid Kenyan phone number (e.g. 0712345678).' });
        return;
      }

      const { status: httpStatus, data } = await paystackRequest('POST', '/charge', cfg.key, {
        email,
        amount: amountKes * 100,
        currency: 'KES',
        reference,
        mobile_money: {
          phone,
          provider: 'mpesa',
        },
        metadata: {
          purpose: 'exam_setter',
          schoolCode,
          userEmail: email,
        },
      });

      const chargeData = (data.data || {}) as Record<string, unknown>;
      if (httpStatus < 200 || httpStatus >= 300 || data.status !== true) {
        const rawErr = String(data.message || 'Paystack could not start the M-Pesa prompt.');
        const friendlyErr =
          cfg.mode === 'test' && /charge attempted|invalid|test/i.test(rawErr) && phone !== '+254710000000'
            ? 'Paystack Test Mode does not send real M-Pesa prompts to live phone numbers. Use 0710000000 to test now, or replace PAYSTACK_SECRET_KEY with your Live Secret Key (sk_live_...) in Settings > Secrets for real phone prompts.'
            : rawErr;
        res.status(cfg.mode === 'test' && phone !== '+254710000000' ? 400 : 502).json({
          error: friendlyErr,
        });
        return;
      }

      const finalRef = String(chargeData.reference || reference);
      const record: ExamPaymentRecord = {
        checkoutRequestId: finalRef,
        provider: 'paystack',
        phone,
        amount: amountKes,
        status: 'pending',
        resultDesc: String(
          chargeData.display_text ||
            `Pay KSh ${amountKes.toLocaleString('en-KE')} via M-Pesa prompt sent to ${phone}. Waiting for confirmation…`,
        ),
        schoolCode,
        userEmail: email,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      if (String(chargeData.status || '').toLowerCase() === 'success') {
        record.status = 'paid';
        record.receipt = finalRef;
        record.resultDesc = `KSh ${amountKes.toLocaleString('en-KE')} payment confirmed via Paystack!`;
      }
      examPayments.set(finalRef, record);
      saveExamPayments();

      res.json({
        ok: true,
        provider: 'paystack',
        method: 'mpesa',
        checkoutRequestId: finalRef,
        reference: finalRef,
        amount: amountKes,
        mode: cfg.mode,
        status: record.status,
        customerMessage: record.resultDesc,
      });
      return;
    }

    // Hosted Paystack Checkout (works seamlessly in both Test Mode & Live Mode)
    const callbackUrl = safePaystackCallbackUrl();
    const initPayload: Record<string, unknown> = {
      email,
      amount: amountKes * 100,
      currency: 'KES',
      reference,
      channels: ['mobile_money', 'card'],
      metadata: {
        purpose: 'exam_setter',
        schoolCode,
        userEmail: email,
      },
    };
    if (callbackUrl) initPayload.callback_url = callbackUrl;

    const { status: httpStatus, data } = await paystackRequest(
      'POST',
      '/transaction/initialize',
      cfg.key,
      initPayload,
    );

    const initData = (data.data || {}) as Record<string, unknown>;
    const authUrl = initData.authorization_url;
    if (httpStatus < 200 || httpStatus >= 300 || data.status !== true || !isSafeHttpsUrl(authUrl)) {
      res.status(502).json({
        error: String(data.message || 'Paystack could not create checkout link.'),
      });
      return;
    }

    const finalRef = String(initData.reference || reference);
    const record: ExamPaymentRecord = {
      checkoutRequestId: finalRef,
      provider: 'paystack',
      phone: '',
      amount: amountKes,
      status: 'pending',
      resultDesc: `Open the Paystack checkout link to pay KSh ${amountKes.toLocaleString('en-KE')}.`,
      schoolCode,
      userEmail: email,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    examPayments.set(finalRef, record);
    saveExamPayments();

    res.json({
      ok: true,
      provider: 'paystack',
      method: 'checkout',
      checkoutRequestId: finalRef,
      reference: finalRef,
      authorizationUrl: authUrl,
      amount: amountKes,
      mode: cfg.mode,
      status: 'pending',
      customerMessage: record.resultDesc,
    });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Unable to start Paystack payment.',
    });
  }
});

app.get('/api/exam-setter/payment/:checkoutRequestId', async (req, res) => {
  const checkoutRequestId = String(req.params.checkoutRequestId || '').trim();
  if (!/^[A-Za-z0-9_-]{6,100}$/.test(checkoutRequestId)) {
    res.status(400).json({ error: 'Invalid payment reference.' });
    return;
  }
  const record = examPayments.get(checkoutRequestId);
  if (!record) {
    res.status(404).json({ error: 'Payment session not found. Please start a new payment.' });
    return;
  }

  // Actively verify pending payments (throttled to every 0.9s)
  if (record.status === 'pending' && Date.now() - (record.lastQueriedAt || 0) >= 900) {
    record.lastQueriedAt = Date.now();
    try {
      if (record.provider === 'paystack') {
        await verifyAndUpdatePaystackExamPayment(record);
      } else {
        const queried = await queryDarajaStkStatus(checkoutRequestId);
        if (queried.state === 'paid') {
          record.status = 'paid';
          record.resultDesc = queried.resultDesc || 'Payment confirmed via M-Pesa.';
          record.updatedAt = new Date().toISOString();
          saveExamPayments();
        } else if (queried.state === 'failed') {
          record.status = 'failed';
          record.resultDesc = queried.resultDesc || 'Payment cancelled or failed.';
          record.updatedAt = new Date().toISOString();
          saveExamPayments();
        } else if (queried.resultDesc) {
          record.resultDesc = queried.resultDesc;
        }
      }
    } catch {
      // keep pending; webhook or next poll will confirm
    }
  }

  res.json({
    checkoutRequestId: record.checkoutRequestId,
    provider: record.provider || 'daraja',
    status: record.status,
    amount: record.amount,
    receipt: record.receipt || '',
    resultDesc: record.resultDesc || '',
    updatedAt: record.updatedAt,
  });
});

app.post('/api/kirwa-ai/generate-exam', async (req, res) => {
  let lockedPayment: ExamPaymentRecord | undefined;
  try {
    const body = req.body as {
      userRole?: unknown;
      paymentReference?: unknown;
      checkoutRequestId?: unknown;
      subject?: unknown;
      className?: unknown;
      curriculum?: unknown;
      assessmentName?: unknown;
      term?: unknown;
      duration?: unknown;
      topics?: unknown;
      totalMarks?: unknown;
      format?: unknown;
      totalQuestionsCount?: unknown;
      mcqRange?: unknown;
      structRange?: unknown;
      mcqCount?: unknown;
      description?: unknown;
      includeDiagrams?: unknown;
      includeTables?: unknown;
      includeGraphs?: unknown;
      engine?: unknown;
    };

    const rawRole = String(body?.userRole || '').toUpperCase().trim();
    if (!TEACHER_EXAM_ROLES.has(rawRole)) {
      res.status(403).json({
        error: 'Only teachers and academic staff are allowed to use the Kirwa AI Exam Setter.',
      });
      return;
    }

    // Server-enforced KSh 2 payment gate (price always comes from EXAM_SETTER_FEE_KES)
    const paymentRef = String(body?.paymentReference || body?.checkoutRequestId || '').trim();
    if (!paymentRef) {
      res.status(402).json({
        error: `Please pay KSh ${EXAM_SETTER_FEE_KES} via Paystack before generating this exam paper.`,
        requiredAmount: EXAM_SETTER_FEE_KES,
      });
      return;
    }
    const payment = examPayments.get(paymentRef);
    if (!payment) {
      res.status(402).json({
        error: `Payment reference not found. Please pay KSh ${EXAM_SETTER_FEE_KES} first.`,
        requiredAmount: EXAM_SETTER_FEE_KES,
      });
      return;
    }
    if (payment.status === 'pending' && payment.provider === 'paystack') {
      try {
        await verifyAndUpdatePaystackExamPayment(payment);
      } catch {
        // leave status unchanged if verification fails transiently
      }
    }
    if (payment.status === 'consumed') {
      res.status(402).json({
        error: `This KSh ${EXAM_SETTER_FEE_KES} payment has already been used. Please pay KSh ${EXAM_SETTER_FEE_KES} for a new exam paper.`,
        requiredAmount: EXAM_SETTER_FEE_KES,
      });
      return;
    }
    if (payment.status === 'generating') {
      res.status(409).json({
        error: 'An exam is already being generated with this payment. Please wait a moment.',
      });
      return;
    }
    if (payment.status !== 'paid' || payment.amount < EXAM_SETTER_FEE_KES) {
      res.status(402).json({
        error: `Payment of KSh ${EXAM_SETTER_FEE_KES} is not confirmed yet. Complete payment and retry.`,
        requiredAmount: EXAM_SETTER_FEE_KES,
      });
      return;
    }

    const subject = String(body?.subject || '').trim().slice(0, 80);
    const className = String(body?.className || '').trim().slice(0, 60);
    const curriculum = body?.curriculum === '844' ? '8-4-4 (KCSE)' : 'CBC/CBE';
    const assessmentName = String(body?.assessmentName || '').trim().slice(0, 100);
    const term = String(body?.term || 'Term 1').trim().slice(0, 30);
    const duration = String(body?.duration || '2 Hours').trim().slice(0, 40);
    const topics = String(body?.topics || '').trim().slice(0, 1500);
    const totalMarks = Math.max(10, Math.min(200, Math.round(Number(body?.totalMarks) || 50)));
    const format =
      body?.format === 'mcq' || body?.format === 'mixed' ? body.format : 'structured';
    const totalQuestionsCount = Math.max(5, Math.min(60, Math.round(Number(body?.totalQuestionsCount) || 20)));
    const mcqRange = String(body?.mcqRange || '1 - 10').trim().slice(0, 30);
    const structRange = String(body?.structRange || '11 - 20').trim().slice(0, 30);
    const description = String(body?.description || '').trim().slice(0, 1500);
    const includeDiagrams = body?.includeDiagrams !== false;
    const includeTables = body?.includeTables !== false;
    const includeGraphs = body?.includeGraphs !== false;

    if (!subject || !assessmentName || !topics) {
      res.status(400).json({
        error: 'Please fill in the Subject, Assessment Name, and Areas/Topics to be tested.',
      });
      return;
    }

    const formatInstruction =
      format === 'mcq'
        ? `STRICT REQUIREMENT: Generate EXACTLY ${totalQuestionsCount} Multiple Choice Questions (numbered 1 to ${totalQuestionsCount}, with 4 options A-D each). Total marks MUST add up exactly to ${totalMarks}.`
        : format === 'mixed'
          ? `STRICT REQUIREMENT: Generate EXACTLY ${totalQuestionsCount} questions split into two sections: SECTION A (Multiple Choice Questions covering range ${mcqRange}) and SECTION B (Structured Questions covering range ${structRange}). Combined marks across BOTH sections MUST add up EXACTLY to ${totalMarks}.`
          : `STRICT REQUIREMENT: Generate EXACTLY ${totalQuestionsCount} Structured Questions (numbered 1 to ${totalQuestionsCount}, with sub-parts a, b, c where natural). Total marks MUST add up EXACTLY to ${totalMarks}.`;

    const visualInstructions = [
      includeTables
        ? '- Include at least 1-2 questions with a realistic "table" object ({ caption, headers: string[], rows: string[][] }) such as experimental readings, frequency distributions, titration tables, or comparison data.'
        : '- Do NOT include tables.',
      includeGraphs
        ? '- Include at least 1-2 questions with an accurate "graph" object ({ kind: "line"|"parabola"|"velocity_time"|"titration"|"bar"|"scatter", title, xLabel, yLabel, xMin, xMax, yMin, yMax, showGrid: true, series: [{ label, color, points: [{x, y}] }] }) — especially valuable for Mathematics, Physics, Chemistry, Biology, Geography, and Business! Use real mathematically accurate (x, y) points within [xMin, xMax] and [yMin, yMax].'
        : '- Do NOT include graphs.',
      includeDiagrams
        ? '- Include at least 1-2 questions with a "diagram" object ({ kind: "triangle"|"circle"|"rectangle"|"circuit"|"beaker_setup"|"wave"|"ray_diagram"|"cell"|"number_line"|"bar_model", title, caption, labels: string[] }) choosing the best diagram kind for the subject (e.g., triangle/circle/number_line for Math, circuit/wave/ray_diagram for Physics, beaker_setup for Chemistry, cell for Biology, bar_model for general/economics). Provide 3-6 crisp short labels.'
        : '- Do NOT include diagrams.',
    ].join('\n');

    const promptText = `You are a senior Kenyan ${curriculum} examination setter (KNEC/KICD standard).
Generate a realistic, classroom-ready examination paper as STRICT JSON (no markdown, no commentary outside JSON).

CRITICAL MATH & LANGUAGE STANDARDS:
- For powers and exponents, ALWAYS use proper Unicode superscript characters (e.g. x², y³, 10³, 2⁵, aⁿ⁺¹) instead of caret notation like x^2.
- For mathematics questions, avoid overly direct or trivial one-line drills; instead, craft rich, multi-step contextual problem-solving questions (e.g., word problems based on real-life business, engineering, geometry, or kinematics scenarios).
- Include high-quality coordinate geometry graphs, statistical charts, or geometric diagrams where appropriate.
- Ensure questions are perfectly unambiguous, well-phrased, and tailored to CBC/KICD or 8-4-4 syllabus expectations.

Exam Blueprint:
- Assessment Name: ${assessmentName}
- Subject: ${subject}
- Class / Level: ${className || 'Form / Grade'}
- Curriculum: ${curriculum}
- Term: ${term}
- Duration: ${duration}
- Total Marks: ${totalMarks} (STRICT: sum of question marks must equal ${totalMarks})
- Format: ${formatInstruction}
- Topics / Areas to be tested: ${topics}
${description ? `- Teacher's Question Description & Focus: ${description}` : ''}

Visual Elements Rules:
${visualInstructions}

Required JSON Schema:
{
  "title": string,
  "subject": string,
  "className": string,
  "curriculum": "CBC" | "844",
  "term": string,
  "duration": string,
  "totalMarks": number,
  "instructions": string[],
  "sections": [
    {
      "name": string,
      "instructions": string,
      "questions": [
        {
          "number": string,
          "marks": number,
          "type": "mcq" | "structured",
          "prompt": string,
          "options": ["A. ...", "B. ...", "C. ...", "D. ..."],
          "subParts": [{ "label": "a)", "text": string, "marks": number, "lines": number }],
          "lines": number,
          "table": { "caption": string, "headers": string[], "rows": string[][] },
          "graph": {
            "kind": "line" | "parabola" | "velocity_time" | "titration" | "bar" | "scatter",
            "title": string,
            "xLabel": string,
            "yLabel": string,
            "xMin": number,
            "xMax": number,
            "yMin": number,
            "yMax": number,
            "showGrid": true,
            "series": [{ "label": string, "color": "#0B6B7C", "points": [{ "x": number, "y": number }] }]
          },
          "diagram": {
            "kind": "triangle" | "circle" | "rectangle" | "circuit" | "beaker_setup" | "wave" | "ray_diagram" | "cell" | "number_line" | "bar_model",
            "title": string,
            "caption": string,
            "labels": string[]
          },
          "markingGuide": string
        }
      ]
    }
  ]
}

Only include "options" on mcq questions. Only include "table", "graph", or "diagram" on questions that actually use them. Provide accurate worked "markingGuide" answers for every single question.`;

    if (!process.env.GEMINI_API_KEY?.trim()) {
      res.status(503).json({
        error: 'Exam Setter AI is not configured. Add GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    // Lock payment credit before calling Gemini so the same receipt cannot be used twice concurrently
    payment.status = 'generating';
    payment.updatedAt = new Date().toISOString();
    lockedPayment = payment;
    saveExamPayments();

    const interaction = await ai.interactions.create({
      model: GEMINI_MODEL,
      input: promptText,
      system_instruction:
        'You are an expert Kenyan curriculum examination setter. Output ONLY a valid JSON object strictly following the requested schema.',
      generation_config: { thinking_level: 'low' },
      response_format: { type: 'text', mime_type: 'application/json' },
      store: false,
    });
    const rawJsonText = interaction.output_text || '';
    const engineUsed = 'gemini' as const;
    const modelUsed = GEMINI_MODEL;

    if (!rawJsonText.trim()) {
      lockedPayment.status = 'paid';
      lockedPayment.updatedAt = new Date().toISOString();
      saveExamPayments();
      lockedPayment = undefined;
      res.status(502).json({ error: 'The AI returned an empty exam. Please retry (your KSh 2 credit is preserved).' });
      return;
    }

    const exam = extractJsonObject(rawJsonText);
    lockedPayment.status = 'consumed';
    lockedPayment.consumedAt = new Date().toISOString();
    lockedPayment.updatedAt = lockedPayment.consumedAt;
    saveExamPayments();
    lockedPayment = undefined;

    res.json({
      exam,
      engineUsed,
      modelUsed,
    });
  } catch (err) {
    if (lockedPayment) {
      lockedPayment.status = 'paid';
      lockedPayment.updatedAt = new Date().toISOString();
      saveExamPayments();
    }
    const msg = err instanceof Error ? err.message : 'Failed to generate examination.';
    res.status(500).json({ error: msg });
  }
});

app.get('/api/mpesa/status', (_req, res) => {
  const cfg = getDarajaConfig();
  res.json({
    configured: cfg.configured,
    env: cfg.env,
    shortcode: cfg.configured ? cfg.shortcode : '',
  });
});

app.get('/api/mpesa/prewarm', async (_req, res) => {
  const cfg = getDarajaConfig();
  if (!cfg.configured) {
    res.json({ warmed: false, configured: false });
    return;
  }
  const warmed = await prewarmDarajaConnection();
  res.json({ warmed, configured: true, env: cfg.env });
});

app.post('/api/mpesa/stk-push', async (req, res) => {
  try {
    const cfg = getDarajaConfig();
    if (!cfg.configured) {
      res.status(503).json({
        error:
          'M-Pesa Daraja is not configured yet. Add MPESA_CONSUMER_KEY, MPESA_CONSUMER_SECRET, MPESA_SHORTCODE, MPESA_PASSKEY, and MPESA_CALLBACK_URL in Settings > Secrets.',
      });
      return;
    }

    const body = req.body as {
      phone?: unknown;
      amount?: unknown;
      accountRef?: unknown;
      accountReference?: unknown;
      description?: unknown;
    };
    const normalizedPhone = normalizeKenyaPhoneNumber(body?.phone);
    const amount = Math.round(Number(body?.amount) || 0);
    const accountRef =
      String(body?.accountRef || body?.accountReference || 'SCHOOLFEE')
        .replace(/[^a-zA-Z0-9-]/g, '')
        .slice(0, 12) || 'SCHOOLFEE';
    const description = String(body?.description || 'School Fees Payment').slice(0, 13);

    if (!/^254(7|1)\d{8}$/.test(normalizedPhone)) {
      res.status(400).json({ error: 'Enter a valid Kenyan phone number (e.g. 0712345678).' });
      return;
    }
    if (amount < 1 || amount > 150000) {
      res.status(400).json({ error: 'Amount must be between KSh 1 and KSh 150,000.' });
      return;
    }

    const result = await sendDarajaStkPush({
      phone: normalizedPhone,
      amount,
      accountRef,
      description,
    });

    res.json({
      ok: true,
      checkoutRequestId: result.checkoutRequestId,
      dispatchMs: result.dispatchMs,
      customerMessage: result.customerMessage,
    });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'M-Pesa request failed.' });
  }
});

app.post('/api/mpesa/callback', (req, res) => {
  const stkCallback = (
    req.body as {
      Body?: {
        stkCallback?: {
          CheckoutRequestID?: string;
          ResultCode?: number | string;
          ResultDesc?: string;
          CallbackMetadata?: {
            Item?: Array<{ Name?: string; Value?: unknown }>;
          };
        };
      };
    }
  )?.Body?.stkCallback;

  if (stkCallback?.CheckoutRequestID) {
    const checkoutId = String(stkCallback.CheckoutRequestID);
    const resultCode = String(stkCallback.ResultCode ?? '');
    const resultDesc = String(stkCallback.ResultDesc || '');
    const items = stkCallback.CallbackMetadata?.Item || [];
    const receiptItem = items.find((it) => it?.Name === 'MpesaReceiptNumber');
    const amountItem = items.find((it) => it?.Name === 'Amount');
    const receipt = receiptItem?.Value ? String(receiptItem.Value) : '';
    const paidAmount = Number(amountItem?.Value ?? 0);

    console.log(
      '[M-Pesa Callback]',
      JSON.stringify({ CheckoutRequestID: checkoutId, ResultCode: resultCode, ResultDesc: resultDesc, receipt }),
    );

    const existing = examPayments.get(checkoutId);
    if (existing && existing.status !== 'consumed') {
      if (resultCode === '0' && (!paidAmount || paidAmount >= existing.amount)) {
        existing.status = 'paid';
        existing.receipt = receipt || existing.receipt;
        existing.resultDesc = resultDesc || 'Payment confirmed via M-Pesa.';
      } else {
        existing.status = 'failed';
        existing.resultDesc = resultDesc || 'M-Pesa payment was cancelled or failed.';
      }
      existing.updatedAt = new Date().toISOString();
      saveExamPayments();
    }
  }
  res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
});

function getPaystackConfig() {
  const key = (process.env.PAYSTACK_SECRET_KEY || '').trim();
  if (!key) {
    return { configured: false, key: '', mode: 'unconfigured' as const };
  }
  const mode = key.startsWith('sk_live_')
    ? ('live' as const)
    : key.startsWith('sk_test_')
      ? ('test' as const)
      : ('unconfigured' as const);
  return { configured: mode !== 'unconfigured', key, mode };
}

function normalizePaystackKenyaPhone(raw: unknown): string {
  const digits = String(raw || '').replace(/[^\d]/g, '');
  if (/^254(7|1)\d{8}$/.test(digits)) return `+${digits}`;
  if (/^0(7|1)\d{8}$/.test(digits)) return `+254${digits.slice(1)}`;
  if (/^(7|1)\d{8}$/.test(digits)) return `+254${digits}`;
  return '';
}

function safePaystackEmail(raw: unknown): string {
  const email = String(raw || '').trim().toLowerCase();
  if (email && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) && email.length <= 160) {
    return email;
  }
  return 'fees@kirwaanalytics.co.ke';
}

function safePaystackCallbackUrl(): string | undefined {
  const base = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (!base) return undefined;
  try {
    const parsed = new URL(base);
    if (parsed.protocol === 'https:' || (parsed.protocol === 'http:' && parsed.hostname === 'localhost')) {
      return parsed.toString();
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function isSafeHttpsUrl(value: unknown): value is string {
  if (typeof value !== 'string' || !value.trim()) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

async function paystackRequest(
  method: 'GET' | 'POST',
  apiPath: string,
  secretKey: string,
  payload?: Record<string, unknown>,
): Promise<{ status: number; data: Record<string, unknown> }> {
  const response = await fetch(`https://api.paystack.co${apiPath}`, {
    method,
    headers: {
      Authorization: `Bearer ${secretKey}`,
      'Content-Type': 'application/json',
    },
    body: payload ? JSON.stringify(payload) : undefined,
    signal: AbortSignal.timeout(12000),
  });
  const json = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: response.status, data: json };
}

function generatePaystackReference(): string {
  return `KIRWA-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
}

app.get('/api/paystack/status', (_req, res) => {
  const cfg = getPaystackConfig();
  res.json({
    configured: cfg.configured,
    mode: cfg.mode,
  });
});

app.post('/api/paystack/charge-mpesa', async (req, res) => {
  try {
    const cfg = getPaystackConfig();
    if (!cfg.configured) {
      res.status(503).json({
        error:
          'Paystack is not configured yet. Add PAYSTACK_SECRET_KEY in Settings > Secrets to enable M-Pesa prompts.',
      });
      return;
    }

    const body = (req.body || {}) as {
      phone?: unknown;
      amount?: unknown;
      email?: unknown;
      accountRef?: unknown;
      accountReference?: unknown;
      schoolCode?: unknown;
      description?: unknown;
    };

    const phone = normalizePaystackKenyaPhone(body.phone);
    const amountRaw = Number(body.amount);
    const amountKes = Math.round(amountRaw);
    if (!phone) {
      res.status(400).json({ error: 'Enter a valid Kenyan phone number (e.g. 0712345678).' });
      return;
    }
    if (!Number.isFinite(amountRaw) || amountKes < 1 || amountKes > 500000 || Math.abs(amountRaw - amountKes) > 0.0001) {
      res.status(400).json({ error: 'Enter a whole KES amount between 1 and 500,000.' });
      return;
    }

    const email = safePaystackEmail(body.email);
    const accountRef =
      String(body.accountRef || body.accountReference || 'SCHOOLFEE')
        .replace(/[^a-zA-Z0-9_-]/g, '')
        .slice(0, 32) || 'SCHOOLFEE';
    const schoolCode = String(body.schoolCode || '')
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 32);
    const description = String(body.description || `School Fees ${accountRef}`)
      .replace(/[^\w\s.,-]/g, '')
      .slice(0, 80);
    const reference = generatePaystackReference();

    const { status: httpStatus, data } = await paystackRequest('POST', '/charge', cfg.key, {
      email,
      amount: amountKes * 100,
      currency: 'KES',
      reference,
      mobile_money: {
        phone,
        provider: 'mpesa',
      },
      metadata: {
        schoolCode,
        accountRef,
        description,
      },
    });

    const chargeData = (data.data || {}) as Record<string, unknown>;
    if (httpStatus < 200 || httpStatus >= 300 || data.status !== true) {
      const rawErr = String(data.message || 'Paystack declined the M-Pesa prompt request.');
      const friendlyErr =
        cfg.mode === 'test' && /charge attempted|invalid|test/i.test(rawErr) && phone !== '+254710000000'
          ? 'Paystack Test Mode does not send real M-Pesa prompts to live phone numbers. Use 0710000000 to test now, or replace PAYSTACK_SECRET_KEY with your Live Secret Key (sk_live_...) in Settings > Secrets for real phone prompts.'
          : rawErr;
      res.status(cfg.mode === 'test' && phone !== '+254710000000' ? 400 : 502).json({
        error: friendlyErr,
      });
      return;
    }

    res.json({
      ok: true,
      reference: String(chargeData.reference || reference),
      status: String(chargeData.status || 'pay_offline'),
      displayText: String(
        chargeData.display_text || 'M-Pesa prompt sent. Ask the payer to enter their M-Pesa PIN.',
      ),
      message: String(data.message || 'Charge initiated.'),
      amountKes,
    });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Unable to reach Paystack right now.',
    });
  }
});

app.post('/api/paystack/initialize', async (req, res) => {
  try {
    const cfg = getPaystackConfig();
    if (!cfg.configured) {
      res.status(503).json({
        error:
          'Paystack is not configured yet. Add PAYSTACK_SECRET_KEY in Settings > Secrets to enable checkout links.',
      });
      return;
    }

    const body = (req.body || {}) as {
      amount?: unknown;
      email?: unknown;
      accountRef?: unknown;
      accountReference?: unknown;
      schoolCode?: unknown;
      description?: unknown;
    };

    const amountRaw = Number(body.amount);
    const amountKes = Math.round(amountRaw);
    if (!Number.isFinite(amountRaw) || amountKes < 1 || amountKes > 500000 || Math.abs(amountRaw - amountKes) > 0.0001) {
      res.status(400).json({ error: 'Enter a whole KES amount between 1 and 500,000.' });
      return;
    }

    const email = safePaystackEmail(body.email);
    const accountRef =
      String(body.accountRef || body.accountReference || 'SCHOOLFEE')
        .replace(/[^a-zA-Z0-9_-]/g, '')
        .slice(0, 32) || 'SCHOOLFEE';
    const schoolCode = String(body.schoolCode || '')
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 32);
    const description = String(body.description || `School Fees ${accountRef}`)
      .replace(/[^\w\s.,-]/g, '')
      .slice(0, 80);
    const reference = generatePaystackReference();
    const callbackUrl = safePaystackCallbackUrl();

    const payload: Record<string, unknown> = {
      email,
      amount: amountKes * 100,
      currency: 'KES',
      reference,
      channels: ['mobile_money', 'card'],
      metadata: {
        schoolCode,
        accountRef,
        description,
      },
    };
    if (callbackUrl) {
      payload.callback_url = callbackUrl;
    }

    const { status: httpStatus, data } = await paystackRequest(
      'POST',
      '/transaction/initialize',
      cfg.key,
      payload,
    );

    const initData = (data.data || {}) as Record<string, unknown>;
    const authUrl = initData.authorization_url;
    if (httpStatus < 200 || httpStatus >= 300 || data.status !== true || !isSafeHttpsUrl(authUrl)) {
      res.status(502).json({
        error: String(data.message || 'Paystack could not initialize checkout.'),
      });
      return;
    }

    res.json({
      ok: true,
      reference: String(initData.reference || reference),
      authorizationUrl: authUrl,
      amountKes,
    });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Unable to reach Paystack right now.',
    });
  }
});

app.get('/api/paystack/verify/:reference', async (req, res) => {
  try {
    const reference = String(req.params.reference || '').trim();
    if (!/^[A-Za-z0-9_-]{6,80}$/.test(reference)) {
      res.status(400).json({ error: 'Invalid payment reference.' });
      return;
    }

    const cfg = getPaystackConfig();
    if (!cfg.configured) {
      res.status(503).json({
        error: 'Paystack is not configured yet. Add PAYSTACK_SECRET_KEY in Settings > Secrets.',
      });
      return;
    }

    const { status: httpStatus, data } = await paystackRequest(
      'GET',
      `/transaction/verify/${encodeURIComponent(reference)}`,
      cfg.key,
    );

    if (httpStatus < 200 || httpStatus >= 300 || data.status !== true) {
      res.status(httpStatus === 404 ? 404 : 502).json({
        error: String(data.message || 'Could not verify Paystack transaction.'),
      });
      return;
    }

    const tx = (data.data || {}) as Record<string, unknown>;
    const amountMinor = Number(tx.amount || 0);
    const amountKes = Math.round(amountMinor / 100);
    const txStatus = String(tx.status || 'pending');

    res.json({
      ok: txStatus === 'success',
      reference: String(tx.reference || reference),
      status: txStatus,
      amountKes,
      currency: String(tx.currency || 'KES'),
      channel: String(tx.channel || ''),
      paidAt: tx.paid_at ? String(tx.paid_at) : null,
      gatewayResponse: String(tx.gateway_response || ''),
      receipt: String(tx.receipt_number || tx.reference || reference),
    });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Unable to verify payment right now.',
    });
  }
});

interface SchoolSubscriptionRecord {
  reference: string;
  schoolCode: string;
  schoolName: string;
  days: number;
  learnerCount: number;
  amount: number;
  status: 'pending' | 'paid' | 'failed';
  provider: 'paystack';
  phone?: string;
  email?: string;
  receipt?: string;
  resultDesc?: string;
  authorizationUrl?: string;
  createdAt: string;
  updatedAt: string;
  expiresAt?: string;
  lastQueriedAt?: number;
}

const SUBSCRIPTIONS_FILE = path.join(__dirname, '.kirwa-school-subscriptions.json');
const schoolSubscriptions = new Map<string, SchoolSubscriptionRecord>();

function loadSchoolSubscriptions() {
  try {
    if (!fs.existsSync(SUBSCRIPTIONS_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(SUBSCRIPTIONS_FILE, 'utf8')) as SchoolSubscriptionRecord[];
    if (Array.isArray(raw)) {
      raw.forEach((rec) => {
        if (rec?.reference) {
          schoolSubscriptions.set(rec.reference, rec);
        }
      });
    }
  } catch {
    // ignore
  }
}

function saveSchoolSubscriptions() {
  try {
    fs.writeFileSync(
      SUBSCRIPTIONS_FILE,
      JSON.stringify(Array.from(schoolSubscriptions.values()), null, 2),
      'utf8',
    );
  } catch {
    // ignore
  }
}

loadSchoolSubscriptions();

async function verifyAndUpdatePaystackSubscription(record: SchoolSubscriptionRecord): Promise<void> {
  const cfg = getPaystackConfig();
  if (!cfg.configured || !cfg.key) return;
  const { status: httpStatus, data } = await paystackRequest(
    'GET',
    `/transaction/verify/${encodeURIComponent(record.reference)}`,
    cfg.key,
  );
  if (httpStatus >= 200 && httpStatus < 300) {
    const tx = (data.data || {}) as Record<string, unknown>;
    const txStatus = String(tx.status || '').toLowerCase();
    const amountMinor = Number(tx.amount || 0);
    if (txStatus === 'success' && amountMinor >= record.amount * 100) {
      record.status = 'paid';
      record.receipt = String(tx.receipt_number || tx.reference || record.reference);
      record.resultDesc = `KSh ${record.amount.toLocaleString('en-KE')} payment confirmed via Paystack (${String(tx.channel || 'mpesa')}).`;
      record.updatedAt = new Date().toISOString();
      if (!record.expiresAt) {
        record.expiresAt = new Date(Date.now() + record.days * 24 * 60 * 60 * 1000).toISOString();
      }
      saveSchoolSubscriptions();
    } else if (txStatus === 'failed' || txStatus === 'abandoned') {
      record.status = 'failed';
      record.resultDesc = String(tx.gateway_response || 'Payment was cancelled or failed.');
      record.updatedAt = new Date().toISOString();
      saveSchoolSubscriptions();
    }
  }
}

app.get('/api/school/subscription-rates', (_req, res) => {
  res.json({
    ok: true,
    baseDays: 30,
    ratePerLearner: 25,
    dailyRatePerLearner: 25 / 30,
    maxFeeKes: 100000,
    formula: 'Math.round(learnerCount * (days / 30) * 25)',
  });
});

app.post('/api/school/subscribe-paystack', async (req, res) => {
  try {
    const cfg = getPaystackConfig();
    const body = req.body as {
      schoolCode?: unknown;
      schoolName?: unknown;
      days?: unknown;
      learnerCount?: unknown;
      phone?: unknown;
      userEmail?: unknown;
      method?: unknown;
    };

    const schoolCode = String(body.schoolCode || '').trim().toUpperCase();
    if (!schoolCode) {
      res.status(400).json({ error: 'School code is required.' });
      return;
    }
    const schoolName = String(body.schoolName || schoolCode).trim().slice(0, 160);
    const rawDays = Number(body.days);
    const days = Math.min(730, Math.max(1, Math.round(Number.isFinite(rawDays) ? rawDays : 30)));
    const rawLearners = Number(body.learnerCount);
    const learnerCount = Math.round(Number.isFinite(rawLearners) ? rawLearners : 0);
    if (learnerCount < 1) {
      res.status(400).json({
        error: 'At least 1 registered learner is required before paying for a school subscription.',
      });
      return;
    }
    const rawAmount = learnerCount * (days / 30) * 25;
    const amountKes = Math.min(100000, Math.max(1, Math.round(rawAmount)));
    const method = String(body.method || 'mpesa').toLowerCase();
    const reference = `KIRWA-SUB-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
    const email = safePaystackEmail(body.userEmail);

    if (!cfg.configured) {
      res.status(503).json({
        error: 'Paystack is not configured yet. Add PAYSTACK_SECRET_KEY in Settings > Secrets to enable live M-Pesa prompts.',
      });
      return;
    }

    if (method === 'mpesa' || body.phone) {
      const phone = normalizePaystackKenyaPhone(body.phone);
      if (!phone) {
        res.status(400).json({
          error: 'Please enter a valid Kenyan Safaricom phone number (e.g. 07XXXXXXXX or 01XXXXXXXX).',
        });
        return;
      }

      const { status: httpStatus, data } = await paystackRequest('POST', '/charge', cfg.key, {
        amount: amountKes * 100,
        email,
        currency: 'KES',
        reference,
        mobile_money: {
          phone,
          provider: 'mpesa',
        },
        metadata: {
          type: 'school_subscription',
          schoolCode,
          schoolName,
          days,
          learnerCount,
          amountKes,
        },
      });

      const tx = (data.data || {}) as Record<string, unknown>;
      const chargeStatus = String(tx.status || '').toLowerCase();

      if (httpStatus >= 400 || !data.status) {
        const rawErr = String(data.message || 'Paystack could not start the M-Pesa prompt.');
        const isTestRealSimErr =
          cfg.mode === 'test' &&
          (rawErr.toLowerCase().includes('charge attempted') ||
            rawErr.toLowerCase().includes('offline') ||
            rawErr.toLowerCase().includes('could not be initiated'));
        const friendlyErr = isTestRealSimErr
          ? 'Paystack Test Mode does not send real M-Pesa prompts to live phone numbers. Use 0710000000 to test simulation now, or replace PAYSTACK_SECRET_KEY with your Live Secret Key (sk_live_...) in Settings > Secrets for real phone prompts.'
          : rawErr;

        res.status(httpStatus === 400 ? 400 : 502).json({
          error: friendlyErr,
          reference,
          mode: cfg.mode,
        });
        return;
      }

      const isImmediateSuccess = chargeStatus === 'success';
      const record: SchoolSubscriptionRecord = {
        reference,
        schoolCode,
        schoolName,
        days,
        learnerCount,
        amount: amountKes,
        status: isImmediateSuccess ? 'paid' : 'pending',
        provider: 'paystack',
        phone,
        email,
        receipt: isImmediateSuccess ? String(tx.receipt_number || reference) : undefined,
        resultDesc: isImmediateSuccess
          ? `KSh ${amountKes.toLocaleString('en-KE')} payment confirmed via Paystack!`
          : `M-Pesa payment prompt sent to ${phone}. Enter your M-Pesa PIN on your phone to complete.`,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        expiresAt: isImmediateSuccess
          ? new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString()
          : undefined,
      };

      schoolSubscriptions.set(reference, record);
      saveSchoolSubscriptions();

      res.json({
        ok: true,
        reference,
        amount: amountKes,
        days,
        learnerCount,
        status: record.status,
        customerMessage: record.resultDesc,
        expiresAt: record.expiresAt,
        receipt: record.receipt,
        mode: cfg.mode,
      });
      return;
    }

    // Hosted Paystack Checkout
    const callbackUrl = safePaystackCallbackUrl();
    const { status: httpStatus, data } = await paystackRequest(
      'POST',
      '/transaction/initialize',
      cfg.key,
      {
        amount: amountKes * 100,
        email,
        currency: 'KES',
        reference,
        callback_url: callbackUrl,
        channels: ['mobile_money', 'card', 'bank'],
        metadata: {
          type: 'school_subscription',
          schoolCode,
          schoolName,
          days,
          learnerCount,
          amountKes,
        },
      },
    );

    if (httpStatus >= 400 || !data.status) {
      res.status(502).json({
        error: String(data.message || 'Paystack could not create checkout link.'),
      });
      return;
    }

    const initData = (data.data || {}) as Record<string, unknown>;
    const authorizationUrl = String(initData.authorization_url || '');

    const record: SchoolSubscriptionRecord = {
      reference,
      schoolCode,
      schoolName,
      days,
      learnerCount,
      amount: amountKes,
      status: 'pending',
      provider: 'paystack',
      email,
      authorizationUrl,
      resultDesc: `Open Paystack to pay KSh ${amountKes.toLocaleString('en-KE')}.`,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    schoolSubscriptions.set(reference, record);
    saveSchoolSubscriptions();

    res.json({
      ok: true,
      reference,
      amount: amountKes,
      days,
      learnerCount,
      authorizationUrl,
      customerMessage: record.resultDesc,
      mode: cfg.mode,
    });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Unable to start school subscription payment.',
    });
  }
});

app.get('/api/school/subscription/:reference', async (req, res) => {
  try {
    const reference = String(req.params.reference || '').trim();
    const record = schoolSubscriptions.get(reference);
    if (!record) {
      res.status(404).json({ error: 'Subscription payment reference not found.' });
      return;
    }

    if (record.status === 'pending' && Date.now() - (record.lastQueriedAt || 0) >= 900) {
      record.lastQueriedAt = Date.now();
      try {
        await verifyAndUpdatePaystackSubscription(record);
      } catch {
        // keep pending
      }
    }

    res.json({
      ok: true,
      reference: record.reference,
      schoolCode: record.schoolCode,
      schoolName: record.schoolName,
      status: record.status,
      amount: record.amount,
      days: record.days,
      learnerCount: record.learnerCount,
      receipt: record.receipt || '',
      resultDesc: record.resultDesc || '',
      expiresAt: record.expiresAt,
      paidAt: record.status === 'paid' ? record.updatedAt : null,
    });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Unable to query subscription status.',
    });
  }
});

app.post('/api/paystack/webhook', (req, res) => {
  const cfg = getPaystackConfig();
  if (!cfg.configured) {
    res.status(503).json({ error: 'Paystack webhook not configured.' });
    return;
  }

  const signature = String(req.headers['x-paystack-signature'] || '').trim();
  const rawBody = (req as RawBodyRequest).rawBody;
  if (!signature || !rawBody || !/^[0-9a-f]{128}$/i.test(signature)) {
    res.status(401).json({ error: 'Invalid webhook signature.' });
    return;
  }

  const expectedHex = crypto.createHmac('sha512', cfg.key).update(rawBody).digest('hex');
  const sigBuf = Buffer.from(signature, 'hex');
  const expBuf = Buffer.from(expectedHex, 'hex');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    res.status(401).json({ error: 'Webhook signature mismatch.' });
    return;
  }

  const payload = (req.body || {}) as {
    event?: unknown;
    data?: { reference?: unknown; status?: unknown; amount?: unknown; currency?: unknown; receipt_number?: unknown; channel?: unknown };
  };
  const eventName = String(payload.event || '');
  const ref = String(payload.data?.reference || '').trim();
  const statusVal = String(payload.data?.status || '').toLowerCase();
  const amountMinor = Number(payload.data?.amount || 0);
  const currency = String(payload.data?.currency || 'KES').toUpperCase();

  console.log(
    '[Paystack Webhook]',
    JSON.stringify({ event: eventName, reference: ref, status: statusVal }),
  );

  if (ref && eventName === 'charge.success' && statusVal === 'success' && currency === 'KES') {
    const existing = examPayments.get(ref);
    if (existing && existing.status === 'pending' && amountMinor >= existing.amount * 100) {
      existing.status = 'paid';
      existing.receipt = String(payload.data?.receipt_number || ref);
      existing.resultDesc = `KSh ${existing.amount} payment confirmed via Paystack (${String(payload.data?.channel || 'payment')}).`;
      existing.updatedAt = new Date().toISOString();
      saveExamPayments();
    }

    const existingSub = schoolSubscriptions.get(ref);
    if (existingSub && existingSub.status === 'pending' && amountMinor >= existingSub.amount * 100) {
      existingSub.status = 'paid';
      existingSub.receipt = String(payload.data?.receipt_number || ref);
      existingSub.resultDesc = `KSh ${existingSub.amount} subscription payment confirmed via Paystack (${String(payload.data?.channel || 'mpesa')}).`;
      existingSub.updatedAt = new Date().toISOString();
      existingSub.expiresAt = new Date(Date.now() + existingSub.days * 24 * 60 * 60 * 1000).toISOString();
      saveSchoolSubscriptions();
    }
  }

  res.status(200).json({ received: true });
});

async function startServer() {
  const server = http.createServer(app);

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: {
          server,
          path: '/__vite_hmr',
        },
        watch: null,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.use((_req, res) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  const wss = new WebSocketServer({ noServer: true });
  server.on('upgrade', (request, socket, head) => {
    try {
      const pathname = new URL(request.url || '/', 'http://localhost').pathname;
      if (pathname === '/ws/kirwa-meet') {
        wss.handleUpgrade(request, socket, head, (ws) => {
          wss.emit('connection', ws, request);
        });
      }
      // Leave other upgrade paths (e.g. /__vite_hmr) for Vite's own WS server
    } catch {
      socket.destroy();
    }
  });

  const heartbeat = setInterval(() => {
    wss.clients.forEach((client) => {
      const sock = client as WebSocket & { isAlive?: boolean };
      if (sock.isAlive === false) {
        sock.terminate();
        return;
      }
      sock.isAlive = false;
      sock.ping();
    });
  }, 30000);

  wss.on('close', () => clearInterval(heartbeat));

  wss.on('connection', (rawWs) => {
    const ws = rawWs as WebSocket & { isAlive?: boolean };
    ws.isAlive = true;
    ws.on('pong', () => {
      ws.isAlive = true;
    });

    let activeRoom: MeetRoom | null = null;
    let activePeerId: string | null = null;

    const leaveCurrentRoom = () => {
      if (!activeRoom || !activePeerId) return;
      const room = activeRoom;
      const peerId = activePeerId;
      activeRoom = null;
      activePeerId = null;
      if (!room.participants.has(peerId)) return;
      room.participants.delete(peerId);

      let nextHostId = room.hostId;
      if (room.hostId === peerId) {
        const nextPeer = room.participants.values().next().value as MeetParticipant | undefined;
        nextHostId = nextPeer ? nextPeer.id : null;
        room.hostId = nextHostId;
        if (nextPeer) room.hostName = nextPeer.name;
      }

      broadcastRoom(room, {
        type: 'peer:left',
        peerId,
        hostId: nextHostId,
      });
      scheduleRoomCleanup(room);
    };

    ws.on('message', (rawData) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(rawData)) as Record<string, unknown>;
      } catch {
        return;
      }
      const type = String(msg.type || '');

      if (type === 'ping') {
        sendWs(ws, { type: 'pong' });
        return;
      }

      if (type === 'join') {
        const code = normalizeMeetCode(String(msg.roomCode || ''));
        if (!code) {
          sendWs(ws, { type: 'error', message: 'Invalid meeting code.' });
          return;
        }
        const schoolCode = String(msg.schoolCode || 'SCHOOL').trim().toUpperCase().slice(0, 24);
        const name = String(msg.name || 'Participant').trim().slice(0, 80) || 'Participant';
        const role = String(msg.role || 'Staff').trim().slice(0, 40) || 'Staff';
        const requestedTitle = String(msg.title || '').trim().slice(0, 80);

        let room = meetRooms.get(code);
        if (!room) {
          room = {
            code,
            schoolCode,
            title: requestedTitle || 'Kirwa Meet Session',
            hostId: null,
            hostName: name,
            locked: false,
            createdAt: new Date().toISOString(),
            participants: new Map(),
            messages: [],
          };
          meetRooms.set(code, room);
        }

        if (room.locked && room.participants.size > 0) {
          sendWs(ws, { type: 'error', message: 'This meeting is locked by the host.' });
          return;
        }

        if (activeRoom) {
          leaveCurrentRoom();
        }
        if (room.cleanupTimer) {
          clearTimeout(room.cleanupTimer);
          room.cleanupTimer = undefined;
        }

        const peerId = `p_${crypto.randomBytes(6).toString('hex')}`;
        const participant: MeetParticipant = {
          id: peerId,
          name,
          role,
          muted: Boolean(msg.muted),
          videoOff: Boolean(msg.videoOff),
          handRaised: false,
          screenSharing: false,
          speaking: false,
          joinedAt: new Date().toISOString(),
          ws,
        };

        if (!room.hostId || !room.participants.has(room.hostId)) {
          room.hostId = peerId;
          room.hostName = name;
        }
        room.participants.set(peerId, participant);
        activeRoom = room;
        activePeerId = peerId;

        sendWs(ws, {
          type: 'room:init',
          peerId,
          room: {
            code: room.code,
            title: room.title,
            hostId: room.hostId,
            hostName: room.hostName,
            locked: room.locked,
            createdAt: room.createdAt,
          },
          peers: Array.from(room.participants.values())
            .filter((p) => p.id !== peerId)
            .map(serializeParticipant),
          messages: room.messages,
        });

        broadcastRoom(
          room,
          {
            type: 'peer:joined',
            peer: serializeParticipant(participant),
            hostId: room.hostId,
          },
          peerId,
        );
        return;
      }

      if (!activeRoom || !activePeerId) return;
      const room = activeRoom;
      const self = room.participants.get(activePeerId);
      if (!self) return;

      if (type === 'leave') {
        leaveCurrentRoom();
        return;
      }

      if (type === 'state') {
        if (typeof msg.muted === 'boolean') self.muted = msg.muted;
        if (typeof msg.videoOff === 'boolean') self.videoOff = msg.videoOff;
        if (typeof msg.handRaised === 'boolean') self.handRaised = msg.handRaised;
        if (typeof msg.screenSharing === 'boolean') self.screenSharing = msg.screenSharing;
        if (typeof msg.speaking === 'boolean') self.speaking = msg.speaking;
        broadcastRoom(
          room,
          { type: 'peer:updated', peer: serializeParticipant(self) },
          self.id,
        );
        return;
      }

      if (type === 'signal') {
        const targetId = String(msg.targetId || '');
        const target = room.participants.get(targetId);
        if (!target || !msg.signal) return;
        sendWs(target.ws, {
          type: 'signal',
          fromId: self.id,
          signal: msg.signal,
        });
        return;
      }

      if (type === 'chat') {
        const text = String(msg.text || '').trim().slice(0, 1000);
        if (!text) return;
        const chatMsg: MeetChatMessage = {
          id: `m_${crypto.randomBytes(6).toString('hex')}`,
          senderId: self.id,
          senderName: self.name,
          senderRole: self.role,
          text,
          at: new Date().toISOString(),
        };
        room.messages.push(chatMsg);
        if (room.messages.length > 200) {
          room.messages = room.messages.slice(-200);
        }
        broadcastRoom(room, { type: 'chat:message', message: chatMsg });
        return;
      }

      if (type === 'reaction') {
        const allowed = ['👍', '❤️', '👏', '😂', '🎉', '✋'];
        const emoji = String(msg.emoji || '');
        if (!allowed.includes(emoji)) return;
        broadcastRoom(room, {
          type: 'reaction',
          reaction: {
            id: `r_${crypto.randomBytes(4).toString('hex')}`,
            senderId: self.id,
            senderName: self.name,
            emoji,
          },
        });
        return;
      }

      if (type === 'host:muteAll') {
        if (room.hostId !== self.id) return;
        room.participants.forEach((p) => {
          if (p.id === self.id) return;
          p.muted = true;
          sendWs(p.ws, { type: 'host:muted', byName: self.name });
        });
        broadcastRoom(room, {
          type: 'peers:bulkState',
          peers: Array.from(room.participants.values()).map(serializeParticipant),
        });
        return;
      }

      if (type === 'host:toggleLock') {
        if (room.hostId !== self.id) return;
        room.locked = !room.locked;
        broadcastRoom(room, { type: 'room:locked', locked: room.locked });
        return;
      }

      if (type === 'host:end') {
        if (room.hostId !== self.id) return;
        broadcastRoom(room, { type: 'room:ended', byName: self.name });
        room.participants.forEach((p) => {
          if (p.id !== self.id) {
            p.ws.close();
          }
        });
        room.participants.clear();
        if (room.cleanupTimer) clearTimeout(room.cleanupTimer);
        meetRooms.delete(room.code);
        activeRoom = null;
        activePeerId = null;
      }
    });

    ws.on('close', leaveCurrentRoom);
    ws.on('error', leaveCurrentRoom);
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Kirwa Analytics server listening on http://localhost:${PORT}`);
    // Pre-warm Safaricom Daraja OAuth token & keep-alive socket immediately on boot
    void prewarmDarajaConnection();
    const warmInterval = setInterval(() => {
      void prewarmDarajaConnection();
    }, 45 * 60 * 1000);
    warmInterval.unref();
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

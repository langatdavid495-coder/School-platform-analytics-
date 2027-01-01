import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Hand,
  Info,
  Link2,
  Lock,
  MessageSquare,
  Mic,
  MicOff,
  MonitorOff,
  MonitorUp,
  PhoneOff,
  Pin,
  PinOff,
  RefreshCw,
  Send,
  Share2,
  Shield,
  Smile,
  Trash2,
  Unlock,
  Users,
  Video,
  VideoOff,
  VolumeX,
  X,
  Calendar,
  Download,
} from 'lucide-react';
import { ROLE_LABELS, SchoolData, SessionIdentity } from '../../types/kirwa';
import { downloadCsv } from '../../lib/grading';
import { useUI } from '../UI';

interface KirwaMeetModuleProps {
  school: SchoolData;
  session: SessionIdentity;
  initialMeetCode?: string;
  onConsumeInitialCode?: () => void;
}

interface MeetRoomSummary {
  code: string;
  schoolCode: string;
  title: string;
  hostName: string;
  locked: boolean;
  participantCount: number;
  createdAt: string;
}

interface SavedMeetRecord {
  code: string;
  title: string;
  createdAt: string;
  hostName: string;
}

interface ScheduledMeetRecord {
  id: string;
  code: string;
  title: string;
  date: string;
  time: string;
  className: string;
  subject: string;
  hostName: string;
  createdAt: string;
}

interface MeetAttendanceEntry {
  id: string;
  roomCode: string;
  roomTitle: string;
  peerId: string;
  peerName: string;
  role: string;
  joinedAt: string;
  leftAt?: string;
  durationMinutes?: number;
}

interface RemotePeer {
  id: string;
  name: string;
  role: string;
  muted: boolean;
  videoOff: boolean;
  handRaised: boolean;
  screenSharing: boolean;
  speaking: boolean;
  joinedAt: string;
}

interface MeetChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderRole: string;
  text: string;
  at: string;
}

interface FloatingReaction {
  id: string;
  senderName: string;
  emoji: string;
  offsetPct: number;
}

interface RoomInfo {
  code: string;
  title: string;
  hostId: string | null;
  hostName: string;
  locked: boolean;
  createdAt: string;
}

type DrawerTab = 'people' | 'chat' | 'info' | null;
type ConnStatus = 'connecting' | 'connected' | 'reconnecting';

const REACTION_EMOJIS = ['👍', '❤️', '👏', '😂', '🎉', '✋'] as const;

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

function normalizeMeetInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const match = trimmed.match(/[?&]meet=([a-z0-9-]+)/i);
  const candidate = match ? match[1] : trimmed;
  return candidate.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 32);
}

function getInitials(name: string): string {
  const parts = (name || 'U').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
}

function formatDuration(totalSeconds: number): string {
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${mm}:${ss}` : `${mm}:${ss}`;
}

function formatClockTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function avatarTone(name: string): string {
  const tones = [
    'bg-[#1E3A8A]',
    'bg-[#1D4ED8]',
    'bg-[#0F766E]',
    'bg-[#4338CA]',
    'bg-[#B45309]',
    'bg-[#0369A1]',
    'bg-[#334155]',
  ];
  let sum = 0;
  for (let i = 0; i < name.length; i += 1) sum += name.charCodeAt(i);
  return tones[sum % tones.length];
}

interface VideoTileProps {
  stream: MediaStream | null;
  name: string;
  role: string;
  isSelf?: boolean;
  isHost?: boolean;
  muted: boolean;
  videoOff: boolean;
  handRaised: boolean;
  screenSharing: boolean;
  speaking: boolean;
  pinned: boolean;
  compact?: boolean;
  onTogglePin: () => void;
}

const VideoTile: React.FC<VideoTileProps> = ({
  stream,
  name,
  role,
  isSelf = false,
  isHost = false,
  muted,
  videoOff,
  handRaised,
  screenSharing,
  speaking,
  pinned,
  compact = false,
  onTogglePin,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hasLiveVideo = useMemo(() => {
    if (!stream) return false;
    return stream.getVideoTracks().some((t) => t.readyState === 'live' && t.enabled);
  }, [stream]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (el.srcObject !== stream) {
      el.srcObject = stream;
    }
    if (stream) {
      void el.play().catch(() => undefined);
    }
  }, [stream, videoOff, screenSharing]);

  const showVideo = Boolean(stream && hasLiveVideo && (!videoOff || screenSharing));

  return (
    <div
      className={`group relative overflow-hidden rounded-2xl bg-[#1E293B] transition-shadow duration-150 ${
        speaking && !muted ? 'ring-2 ring-[#14B8A6] shadow-[0_0_24px_rgba(20,184,166,0.22)]' : 'ring-1 ring-white/10'
      } ${compact ? 'h-full min-h-[112px] aspect-video shrink-0' : 'h-full w-full min-h-[160px]'}`}
    >
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted={isSelf}
        className={`h-full w-full transition-opacity duration-150 ${
          screenSharing ? 'object-contain bg-[#0F172A]' : 'object-cover'
        } ${isSelf && !screenSharing ? 'scale-x-[-1]' : ''} ${showVideo ? 'opacity-100' : 'opacity-0'}`}
      />

      {!showVideo && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#1E293B]">
          <div
            className={`flex items-center justify-center rounded-full font-display font-semibold text-white shadow-inner ${avatarTone(name)} ${
              compact ? 'h-12 w-12 text-sm' : 'h-20 w-20 text-2xl sm:h-24 sm:w-24 sm:text-3xl'
            }`}
          >
            {getInitials(name)}
          </div>
        </div>
      )}

      {/* Top status badges */}
      <div className="pointer-events-none absolute top-2.5 left-2.5 right-2.5 flex items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {handRaised && (
            <span className="inline-flex items-center gap-1 rounded-lg bg-[#F59E0B] px-2 py-1 text-[11px] font-semibold text-[#0F172A] shadow-sm">
              <Hand className="h-3 w-3" />
              {!compact && 'Hand raised'}
            </span>
          )}
          {screenSharing && (
            <span className="inline-flex items-center gap-1 rounded-lg bg-[#1E3A8A] px-2 py-1 text-[11px] font-medium text-white shadow-sm">
              <MonitorUp className="h-3 w-3" />
              {!compact && 'Presenting'}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={onTogglePin}
          title={pinned ? 'Unpin tile' : 'Pin tile'}
          aria-label={pinned ? `Unpin ${name}` : `Pin ${name}`}
          className={`pointer-events-auto inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#0F172A]/75 text-white backdrop-blur-sm transition-opacity hover:bg-[#0F172A] ${
            pinned ? 'opacity-100 ring-1 ring-[#14B8A6]' : 'opacity-0 group-hover:opacity-100 focus:opacity-100'
          }`}
        >
          {pinned ? <PinOff className="h-3.5 w-3.5 text-[#5EEAD4]" /> : <Pin className="h-3.5 w-3.5" />}
        </button>
      </div>

      {/* Bottom identity scrim */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#0F172A]/85 via-[#0F172A]/45 to-transparent px-3 pb-2.5 pt-7">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-xs font-medium text-white sm:text-[13px]">
              {name}
              {isSelf ? ' (You)' : ''}
              {isHost && !compact ? <span className="ml-1.5 text-[11px] text-[#5EEAD4]">· Host</span> : null}
            </p>
            {!compact && <p className="truncate text-[11px] text-slate-300/90">{role}</p>}
          </div>
          <div
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
              muted ? 'bg-rose-500/90 text-white' : 'bg-[#0F172A]/65 text-slate-100'
            }`}
          >
            {muted ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
          </div>
        </div>
      </div>
    </div>
  );
};

export const KirwaMeetModule: React.FC<KirwaMeetModuleProps> = ({
  school,
  session,
  initialMeetCode,
  onConsumeInitialCode,
}) => {
  const { toast } = useUI();
  const storageKey = `kirwa_meet_history_${school.code}`;
  const userRoleLabel = ROLE_LABELS[session.role] || session.role;

  // Lobby state
  const [phase, setPhase] = useState<'lobby' | 'room'>('lobby');
  const [meetingTitleInput, setMeetingTitleInput] = useState('');
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [creatingRoom, setCreatingRoom] = useState(false);
  const [activeRooms, setActiveRooms] = useState<MeetRoomSummary[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [savedMeetings, setSavedMeetings] = useState<SavedMeetRecord[]>(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      return raw ? (JSON.parse(raw) as SavedMeetRecord[]) : [];
    } catch {
      return [];
    }
  });
  const scheduledKey = `kirwa_meet_scheduled_${school.code}`;
  const attendanceKey = `kirwa_meet_attendance_${school.code}`;
  const [scheduledMeetings, setScheduledMeetings] = useState<ScheduledMeetRecord[]>(() => {
    try {
      const raw = localStorage.getItem(scheduledKey);
      return raw ? (JSON.parse(raw) as ScheduledMeetRecord[]) : [];
    } catch {
      return [];
    }
  });
  const [attendanceLogs, setAttendanceLogs] = useState<MeetAttendanceEntry[]>(() => {
    try {
      const raw = localStorage.getItem(attendanceKey);
      return raw ? (JSON.parse(raw) as MeetAttendanceEntry[]) : [];
    } catch {
      return [];
    }
  });
  const [schedTitle, setSchedTitle] = useState('');
  const [schedDate, setSchedDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [schedTime, setSchedTime] = useState('09:00');
  const [schedClass, setSchedClass] = useState<string>(Object.keys(school.classes || {})[0] || '');
  const [schedSubject, setSchedSubject] = useState('');
  const activeAttIdsRef = useRef<Record<string, { entryId: string; joinedMs: number }>>({});
  const activeRoomMetaRef = useRef<{ code: string; title: string } | null>(null);

  const persistScheduled = useCallback(
    (next: ScheduledMeetRecord[]) => {
      setScheduledMeetings(next);
      try {
        localStorage.setItem(scheduledKey, JSON.stringify(next));
      } catch {
        // ignore quota errors
      }
    },
    [scheduledKey],
  );

  const persistAttendance = useCallback(
    (updater: (prev: MeetAttendanceEntry[]) => MeetAttendanceEntry[]) => {
      setAttendanceLogs((prev) => {
        const next = updater(prev).slice(0, 200);
        try {
          localStorage.setItem(attendanceKey, JSON.stringify(next));
        } catch {
          // ignore quota errors
        }
        return next;
      });
    },
    [attendanceKey],
  );

  const recordPeerJoin = useCallback(
    (roomCode: string, roomTitle: string, peerId: string, peerName: string, role: string) => {
      if (activeAttIdsRef.current[peerId]) return;
      const nowIso = new Date().toISOString();
      const entryId = `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      activeAttIdsRef.current[peerId] = { entryId, joinedMs: Date.now() };
      persistAttendance((prev) => [
        { id: entryId, roomCode, roomTitle, peerId, peerName, role, joinedAt: nowIso },
        ...prev,
      ]);
    },
    [persistAttendance],
  );

  const recordPeerLeave = useCallback(
    (peerId: string) => {
      const rec = activeAttIdsRef.current[peerId];
      if (!rec) return;
      delete activeAttIdsRef.current[peerId];
      const leftIso = new Date().toISOString();
      const mins = Math.max(1, Math.round((Date.now() - rec.joinedMs) / 60000));
      persistAttendance((prev) =>
        prev.map((e) =>
          e.id === rec.entryId ? { ...e, leftAt: leftIso, durationMinutes: mins } : e,
        ),
      );
    },
    [persistAttendance],
  );

  const finalizeAllAttendance = useCallback(() => {
    const ids = Object.keys(activeAttIdsRef.current);
    ids.forEach((pid) => recordPeerLeave(pid));
  }, [recordPeerLeave]);

  const handleScheduleMeeting = (e: React.FormEvent) => {
    e.preventDefault();
    const title = schedTitle.trim() || `${schedClass || 'School'} ${schedSubject || 'Online Session'}`.trim();
    const slug = `${school.code.slice(0, 4)}-${Math.random().toString(36).slice(2, 6)}-${Date.now().toString(36).slice(-3)}`
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, '');
    const rec: ScheduledMeetRecord = {
      id: `sch-${Date.now()}`,
      code: slug,
      title,
      date: schedDate,
      time: schedTime,
      className: schedClass,
      subject: schedSubject.trim(),
      hostName: session.name,
      createdAt: new Date().toISOString(),
    };
    persistScheduled([rec, ...scheduledMeetings]);
    setSchedTitle('');
    toast(`Scheduled "${title}" for ${schedDate} at ${schedTime}.`, 'success');
  };

  const exportAttendanceCsv = () => {
    if (attendanceLogs.length === 0) {
      toast('No meeting attendance recorded yet.', 'error');
      return;
    }
    downloadCsv(`Kirwa_Meet_Attendance_${school.code}.csv`, [
      ['ROOM CODE', 'MEETING TITLE', 'PARTICIPANT', 'ROLE', 'JOINED AT', 'LEFT AT', 'DURATION (MIN)'],
      ...attendanceLogs.map((a) => [
        a.roomCode,
        a.roomTitle,
        a.peerName,
        a.role,
        new Date(a.joinedAt).toLocaleString(),
        a.leftAt ? new Date(a.leftAt).toLocaleString() : 'Active',
        a.durationMinutes ?? '',
      ]),
    ]);
    toast('Attendance CSV downloaded.', 'success');
  };

  const [deviceNotice, setDeviceNotice] = useState<string>('');
  const [previewReady, setPreviewReady] = useState(false);

  // Media preferences (shared between lobby preview and active call)
  const [muted, setMuted] = useState(false);
  const [videoOff, setVideoOff] = useState(false);
  const [screenSharing, setScreenSharing] = useState(false);
  const [handRaised, setHandRaised] = useState(false);
  const [speaking, setSpeaking] = useState(false);

  // Active meeting state
  const [connStatus, setConnStatus] = useState<ConnStatus>('connecting');
  const [roomInfo, setRoomInfo] = useState<RoomInfo | null>(null);
  const [selfId, setSelfId] = useState<string | null>(null);
  const [peers, setPeers] = useState<Record<string, RemotePeer>>({});
  const [remoteStreams, setRemoteStreams] = useState<Record<string, MediaStream>>({});
  const [localDisplayStream, setLocalDisplayStream] = useState<MediaStream | null>(null);
  const [messages, setMessages] = useState<MeetChatMessage[]>([]);
  const [chatDraft, setChatDraft] = useState('');
  const [unreadChat, setUnreadChat] = useState(0);
  const [reactions, setReactions] = useState<FloatingReaction[]>([]);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>(null);
  const [showReactionsMenu, setShowReactionsMenu] = useState(false);
  const [showLeaveMenu, setShowLeaveMenu] = useState(false);
  const [pinnedId, setPinnedId] = useState<string | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [copiedFlag, setCopiedFlag] = useState<'code' | 'link' | 'invite' | null>(null);

  // Refs for cleanup and real-time closures
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const localCamStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reconnectAttemptRef = useRef(0);
  const intentionalLeaveRef = useRef(false);
  const activeJoinTargetRef = useRef<{ code: string; title?: string } | null>(null);
  const pcsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const pendingIceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const audioCtxRef = useRef<AudioContext | null>(null);
  const speakingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  // Refs reflecting latest state inside WS/WebRTC callbacks
  const selfIdRef = useRef<string | null>(null);
  const mutedRef = useRef(muted);
  const videoOffRef = useRef(videoOff);
  const handRaisedRef = useRef(handRaised);
  const screenSharingRef = useRef(screenSharing);
  const speakingRef = useRef(speaking);
  const drawerTabRef = useRef<DrawerTab>(drawerTab);
  const phaseRef = useRef<'lobby' | 'room'>(phase);

  useEffect(() => { selfIdRef.current = selfId; }, [selfId]);
  useEffect(() => { mutedRef.current = muted; }, [muted]);
  useEffect(() => { videoOffRef.current = videoOff; }, [videoOff]);
  useEffect(() => { handRaisedRef.current = handRaised; }, [handRaised]);
  useEffect(() => { screenSharingRef.current = screenSharing; }, [screenSharing]);
  useEffect(() => { speakingRef.current = speaking; }, [speaking]);
  useEffect(() => { drawerTabRef.current = drawerTab; }, [drawerTab]);
  useEffect(() => { phaseRef.current = phase; }, [phase]);

  // Persist saved meeting history per school
  const persistSavedMeetings = useCallback(
    (next: SavedMeetRecord[]) => {
      setSavedMeetings(next);
      try {
        localStorage.setItem(storageKey, JSON.stringify(next.slice(0, 12)));
      } catch {
        // ignore storage quota errors
      }
    },
    [storageKey],
  );

  const rememberMeeting = useCallback(
    (rec: SavedMeetRecord) => {
      const next = [rec, ...savedMeetings.filter((m) => m.code !== rec.code)].slice(0, 12);
      persistSavedMeetings(next);
    },
    [persistSavedMeetings, savedMeetings],
  );

  const sendWs = useCallback((payload: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }, []);

  const fetchActiveRooms = useCallback(async () => {
    setLoadingRooms(true);
    try {
      const res = await fetch(
        `/api/kirwa-meet/rooms?schoolCode=${encodeURIComponent(school.code)}`,
      );
      if (!res.ok) return;
      const data = (await res.json()) as { rooms?: MeetRoomSummary[] };
      setActiveRooms(Array.isArray(data.rooms) ? data.rooms : []);
    } catch {
      // ignore transient network errors
    } finally {
      setLoadingRooms(false);
    }
  }, [school.code]);

  useEffect(() => {
    if (phase !== 'lobby') return;
    void fetchActiveRooms();
    const id = setInterval(() => void fetchActiveRooms(), 15000);
    return () => clearInterval(id);
  }, [fetchActiveRooms, phase]);

  // Acquire local camera/mic stream safely
  const ensureLocalMedia = useCallback(async () => {
    if (localCamStreamRef.current) {
      setLocalDisplayStream((prev) =>
        screenSharingRef.current ? prev : localCamStreamRef.current,
      );
      return localCamStreamRef.current;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setDeviceNotice('Camera and microphone are unavailable in this browser. You can still join to view, chat, and share your screen.');
      setMuted(true);
      setVideoOff(true);
      return null;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      stream.getAudioTracks().forEach((t) => { t.enabled = !mutedRef.current; });
      stream.getVideoTracks().forEach((t) => { t.enabled = !videoOffRef.current; });
      localCamStreamRef.current = stream;
      if (!screenSharingRef.current) {
        setLocalDisplayStream(stream);
      }
      setDeviceNotice('');
      setPreviewReady(true);
      return stream;
    } catch {
      // Fallback: try audio-only if camera failed
      try {
        const audioOnly = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true },
        });
        audioOnly.getAudioTracks().forEach((t) => { t.enabled = !mutedRef.current; });
        localCamStreamRef.current = audioOnly;
        setVideoOff(true);
        setDeviceNotice('No camera detected or camera permission denied. Joining with microphone only.');
        setPreviewReady(true);
        return audioOnly;
      } catch {
        setMuted(true);
        setVideoOff(true);
        setDeviceNotice('Camera & mic permissions are blocked or unavailable. You can still join in listener/chat mode.');
        setPreviewReady(false);
        return null;
      }
    }
  }, []);

  // Initialize lobby preview
  useEffect(() => {
    void ensureLocalMedia();
  }, [ensureLocalMedia]);

  // Attach local camera stream to lobby preview element
  useEffect(() => {
    if (phase !== 'lobby') return;
    const el = previewVideoRef.current;
    if (!el) return;
    const stream = localCamStreamRef.current;
    if (el.srcObject !== stream) {
      el.srcObject = stream;
    }
    if (stream) {
      void el.play().catch(() => undefined);
    }
  }, [phase, previewReady, videoOff]);

  // Sync mute & camera enabled flags onto actual tracks
  useEffect(() => {
    const camStream = localCamStreamRef.current;
    if (!camStream) return;
    camStream.getAudioTracks().forEach((t) => { t.enabled = !muted; });
    camStream.getVideoTracks().forEach((t) => { t.enabled = !videoOff; });
  }, [muted, videoOff]);

  // Web Audio speaking detection while in active room
  useEffect(() => {
    if (phase !== 'room') {
      if (speakingTimerRef.current) {
        clearInterval(speakingTimerRef.current);
        speakingTimerRef.current = null;
      }
      if (audioCtxRef.current) {
        void audioCtxRef.current.close().catch(() => undefined);
        audioCtxRef.current = null;
      }
      if (speakingRef.current) setSpeaking(false);
      return;
    }

    const stream = localCamStreamRef.current;
    const audioTrack = stream?.getAudioTracks()[0];
    if (!stream || !audioTrack) return;

    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    let ctx: AudioContext | null = null;
    try {
      ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      speakingTimerRef.current = setInterval(() => {
        if (mutedRef.current) {
          if (speakingRef.current) {
            setSpeaking(false);
            sendWs({ type: 'state', speaking: false });
          }
          return;
        }
        if (ctx && ctx.state === 'suspended') {
          void ctx.resume().catch(() => undefined);
        }
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i += 1) sum += data[i];
        const avg = sum / data.length;
        const isNowSpeaking = avg > 20;
        if (isNowSpeaking !== speakingRef.current) {
          setSpeaking(isNowSpeaking);
          sendWs({ type: 'state', speaking: isNowSpeaking });
        }
      }, 200);
    } catch {
      // ignore AudioContext restriction errors
    }

    return () => {
      if (speakingTimerRef.current) {
        clearInterval(speakingTimerRef.current);
        speakingTimerRef.current = null;
      }
      if (ctx) {
        void ctx.close().catch(() => undefined);
        audioCtxRef.current = null;
      }
    };
  }, [phase, sendWs]);

  // Elapsed meeting timer
  useEffect(() => {
    if (phase !== 'room') {
      setElapsedSeconds(0);
      return;
    }
    const id = setInterval(() => setElapsedSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [phase]);

  // Scroll chat to latest message when chat drawer is open
  useEffect(() => {
    if (drawerTab === 'chat') {
      setUnreadChat(0);
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [drawerTab, messages.length]);

  // Peer connection helpers
  const closePeerConnection = useCallback((peerId: string) => {
    const pc = pcsRef.current.get(peerId);
    if (pc) {
      pc.onicecandidate = null;
      pc.ontrack = null;
      pc.onconnectionstatechange = null;
      pc.close();
      pcsRef.current.delete(peerId);
    }
    pendingIceRef.current.delete(peerId);
    setRemoteStreams((prev) => {
      if (!(peerId in prev)) return prev;
      const next = { ...prev };
      delete next[peerId];
      return next;
    });
  }, []);

  const closeAllPeerConnections = useCallback(() => {
    Array.from(pcsRef.current.keys()).forEach((id) => closePeerConnection(id));
  }, [closePeerConnection]);

  const getOutgoingTracks = useCallback((): { audio: MediaStreamTrack | null; video: MediaStreamTrack | null } => {
    const audio = localCamStreamRef.current?.getAudioTracks()[0] || null;
    const screenVideo = screenStreamRef.current?.getVideoTracks()[0] || null;
    const camVideo = localCamStreamRef.current?.getVideoTracks()[0] || null;
    return { audio, video: screenVideo || camVideo };
  }, []);

  const createPeerConnection = useCallback(
    (peerId: string): RTCPeerConnection => {
      const existing = pcsRef.current.get(peerId);
      if (existing) return existing;

      const pc = new RTCPeerConnection(RTC_CONFIG);
      pcsRef.current.set(peerId, pc);

      const { audio, video } = getOutgoingTracks();
      const outgoingStream = new MediaStream();
      if (audio) {
        outgoingStream.addTrack(audio);
        pc.addTrack(audio, outgoingStream);
      }
      if (video) {
        outgoingStream.addTrack(video);
        pc.addTrack(video, outgoingStream);
      }

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          sendWs({
            type: 'signal',
            targetId: peerId,
            signal: { type: 'ice', candidate: event.candidate.toJSON() },
          });
        }
      };

      pc.ontrack = (event) => {
        const incoming = event.streams[0];
        if (incoming) {
          setRemoteStreams((prev) => ({ ...prev, [peerId]: incoming }));
        } else {
          setRemoteStreams((prev) => {
            const current = prev[peerId] ? new MediaStream(prev[peerId].getTracks()) : new MediaStream();
            if (!current.getTracks().some((t) => t.id === event.track.id)) {
              current.addTrack(event.track);
            }
            return { ...prev, [peerId]: current };
          });
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed') {
          pc.restartIce?.();
        }
      };

      return pc;
    },
    [getOutgoingTracks, sendWs],
  );

  const initiateOfferIfDeterministic = useCallback(
    async (remotePeerId: string) => {
      const myId = selfIdRef.current;
      if (!myId || myId <= remotePeerId) return;
      const pc = createPeerConnection(remotePeerId);
      try {
        const offer = await pc.createOffer({
          offerToReceiveAudio: true,
          offerToReceiveVideo: true,
        });
        await pc.setLocalDescription(offer);
        sendWs({
          type: 'signal',
          targetId: remotePeerId,
          signal: { type: 'offer', sdp: pc.localDescription },
        });
      } catch {
        // ignore transient negotiation errors
      }
    },
    [createPeerConnection, sendWs],
  );

  const flushPendingIce = useCallback(async (peerId: string, pc: RTCPeerConnection) => {
    const queue = pendingIceRef.current.get(peerId);
    if (!queue || queue.length === 0) return;
    pendingIceRef.current.delete(peerId);
    for (const candidate of queue) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // ignore stale candidate
      }
    }
  }, []);

  const stopScreenShare = useCallback(() => {
    const screenStream = screenStreamRef.current;
    if (screenStream) {
      screenStream.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
    }
    const camTrack = localCamStreamRef.current?.getVideoTracks()[0] || null;
    pcsRef.current.forEach((pc) => {
      const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
      if (sender) {
        void sender.replaceTrack(camTrack).catch(() => undefined);
      }
    });
    setLocalDisplayStream(localCamStreamRef.current);
    setScreenSharing(false);
    sendWs({ type: 'state', screenSharing: false });
  }, [sendWs]);

  const toggleScreenShare = useCallback(async () => {
    if (screenSharingRef.current) {
      stopScreenShare();
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
      toast('Screen sharing is not supported in this browser.', 'error');
      return;
    }
    try {
      const screenStream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false,
      });
      const screenTrack = screenStream.getVideoTracks()[0];
      if (!screenTrack) {
        screenStream.getTracks().forEach((t) => t.stop());
        return;
      }
      screenStreamRef.current = screenStream;
      pcsRef.current.forEach((pc) => {
        const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
        if (sender) {
          void sender.replaceTrack(screenTrack).catch(() => undefined);
        } else {
          pc.addTrack(screenTrack, screenStream);
        }
      });
      setLocalDisplayStream(screenStream);
      setScreenSharing(true);
      sendWs({ type: 'state', screenSharing: true });
      screenTrack.onended = () => {
        stopScreenShare();
      };
    } catch {
      // User cancelled picker or browser blocked capture
    }
  }, [sendWs, stopScreenShare, toast]);

  const teardownRoomSession = useCallback(
    (returnToLobby: boolean) => {
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (screenStreamRef.current) {
        screenStreamRef.current.getTracks().forEach((t) => t.stop());
        screenStreamRef.current = null;
      }
      closeAllPeerConnections();
      if (wsRef.current) {
        const ws = wsRef.current;
        wsRef.current = null;
        ws.onopen = null;
        ws.onmessage = null;
        ws.onclose = null;
        ws.onerror = null;
        try {
          ws.close();
        } catch {
          // ignore
        }
      }
      setScreenSharing(false);
      setHandRaised(false);
      setSpeaking(false);
      setPeers({});
      setRemoteStreams({});
      setMessages([]);
      setUnreadChat(0);
      setPinnedId(null);
      setShowLeaveMenu(false);
      setShowReactionsMenu(false);
      setLocalDisplayStream(localCamStreamRef.current);
      if (returnToLobby) {
        setDrawerTab(null);
        setRoomInfo(null);
        setSelfId(null);
        setPhase('lobby');
        activeJoinTargetRef.current = null;
      }
    },
    [closeAllPeerConnections],
  );

  // Full cleanup on unmount (stop camera/mic tracks too)
  useEffect(() => {
    return () => {
      intentionalLeaveRef.current = true;
      teardownRoomSession(false);
      if (localCamStreamRef.current) {
        localCamStreamRef.current.getTracks().forEach((t) => t.stop());
        localCamStreamRef.current = null;
      }
    };
  }, [teardownRoomSession]);

  const connectRoomWebSocket = useCallback(
    (code: string, title?: string, isReconnect = false) => {
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (wsRef.current) {
        const old = wsRef.current;
        wsRef.current = null;
        old.onclose = null;
        try { old.close(); } catch { /* ignore */ }
      }
      closeAllPeerConnections();

      setConnStatus(isReconnect ? 'reconnecting' : 'connecting');
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws/kirwa-meet`);
      wsRef.current = ws;

      ws.onopen = () => {
        reconnectAttemptRef.current = 0;
        ws.send(
          JSON.stringify({
            type: 'join',
            roomCode: code,
            schoolCode: school.code,
            name: session.name,
            role: userRoleLabel,
            title: title || '',
            muted: mutedRef.current,
            videoOff: videoOffRef.current,
          }),
        );
      };

      ws.onmessage = async (event) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(event.data)) as Record<string, unknown>;
        } catch {
          return;
        }
        const type = String(msg.type || '');

        if (type === 'room:init') {
          const myId = String(msg.peerId || '');
          const room = msg.room as RoomInfo;
          const peerList = Array.isArray(msg.peers) ? (msg.peers as RemotePeer[]) : [];
          const msgList = Array.isArray(msg.messages) ? (msg.messages as MeetChatMessage[]) : [];

          selfIdRef.current = myId;
          setSelfId(myId);
          setRoomInfo(room);
          setConnStatus('connected');
          setMessages(msgList);

          const peerMap: Record<string, RemotePeer> = {};
          peerList.forEach((p) => { peerMap[p.id] = p; });
          setPeers(peerMap);

          rememberMeeting({
            code: room.code,
            title: room.title,
            createdAt: room.createdAt,
            hostName: room.hostName,
          });

          activeRoomMetaRef.current = { code: room.code, title: room.title };
          recordPeerJoin(room.code, room.title, myId, session.name, userRoleLabel);
          peerList.forEach((p) => {
            recordPeerJoin(room.code, room.title, p.id, p.name, p.role);
          });

          // Create WebRTC peer connections; deterministic offerer prevents glare
          for (const p of peerList) {
            createPeerConnection(p.id);
            void initiateOfferIfDeterministic(p.id);
          }
          return;
        }

        if (type === 'peer:joined') {
          const peer = msg.peer as RemotePeer;
          const hostId = (msg.hostId as string | null) ?? null;
          setPeers((prev) => ({ ...prev, [peer.id]: peer }));
          setRoomInfo((prev) => (prev ? { ...prev, hostId } : prev));
          if (activeRoomMetaRef.current) {
            recordPeerJoin(
              activeRoomMetaRef.current.code,
              activeRoomMetaRef.current.title,
              peer.id,
              peer.name,
              peer.role,
            );
          }
          createPeerConnection(peer.id);
          void initiateOfferIfDeterministic(peer.id);
          toast(`${peer.name} joined the meeting.`, 'info');
          return;
        }

        if (type === 'peer:left') {
          const peerId = String(msg.peerId || '');
          const hostId = (msg.hostId as string | null) ?? null;
          recordPeerLeave(peerId);
          closePeerConnection(peerId);
          setPeers((prev) => {
            if (!(peerId in prev)) return prev;
            const next = { ...prev };
            delete next[peerId];
            return next;
          });
          setRoomInfo((prev) => (prev ? { ...prev, hostId } : prev));
          setPinnedId((prev) => (prev === peerId ? null : prev));
          return;
        }

        if (type === 'peer:updated') {
          const peer = msg.peer as RemotePeer;
          setPeers((prev) => ({ ...prev, [peer.id]: peer }));
          return;
        }

        if (type === 'peers:bulkState') {
          const list = Array.isArray(msg.peers) ? (msg.peers as RemotePeer[]) : [];
          const myId = selfIdRef.current;
          const nextMap: Record<string, RemotePeer> = {};
          list.forEach((p) => {
            if (p.id !== myId) nextMap[p.id] = p;
          });
          setPeers(nextMap);
          return;
        }

        if (type === 'signal') {
          const fromId = String(msg.fromId || '');
          const signal = msg.signal as {
            type?: string;
            sdp?: RTCSessionDescriptionInit;
            candidate?: RTCIceCandidateInit;
          };
          if (!fromId || !signal) return;
          const pc = createPeerConnection(fromId);

          if (signal.type === 'offer' && signal.sdp) {
            try {
              await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
              await flushPendingIce(fromId, pc);
              const answer = await pc.createAnswer();
              await pc.setLocalDescription(answer);
              sendWs({
                type: 'signal',
                targetId: fromId,
                signal: { type: 'answer', sdp: pc.localDescription },
              });
            } catch {
              // ignore negotiation glitch
            }
          } else if (signal.type === 'answer' && signal.sdp) {
            try {
              await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
              await flushPendingIce(fromId, pc);
            } catch {
              // ignore
            }
          } else if (signal.type === 'ice' && signal.candidate) {
            if (pc.remoteDescription) {
              try {
                await pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
              } catch {
                // ignore
              }
            } else {
              const queue = pendingIceRef.current.get(fromId) || [];
              queue.push(signal.candidate);
              pendingIceRef.current.set(fromId, queue);
            }
          }
          return;
        }

        if (type === 'chat:message') {
          const chatMsg = msg.message as MeetChatMessage;
          setMessages((prev) => [...prev.slice(-199), chatMsg]);
          if (drawerTabRef.current !== 'chat' && chatMsg.senderId !== selfIdRef.current) {
            setUnreadChat((c) => c + 1);
          }
          return;
        }

        if (type === 'reaction') {
          const r = msg.reaction as { id: string; senderName: string; emoji: string };
          if (!r) return;
          const offsetPct = 14 + Math.floor(Math.random() * 72);
          setReactions((prev) => [...prev.slice(-18), { ...r, offsetPct }]);
          setTimeout(() => {
            setReactions((prev) => prev.filter((item) => item.id !== r.id));
          }, 3000);
          return;
        }

        if (type === 'room:locked') {
          const locked = Boolean(msg.locked);
          setRoomInfo((prev) => (prev ? { ...prev, locked } : prev));
          toast(locked ? 'Meeting locked by host.' : 'Meeting unlocked by host.', 'info');
          return;
        }

        if (type === 'host:muted') {
          const byName = String(msg.byName || 'The host');
          setMuted(true);
          localCamStreamRef.current?.getAudioTracks().forEach((t) => { t.enabled = false; });
          sendWs({ type: 'state', muted: true, speaking: false });
          toast(`${byName} muted everyone.`, 'info');
          return;
        }

        if (type === 'room:ended') {
          const byName = String(msg.byName || 'The host');
          intentionalLeaveRef.current = true;
          toast(`${byName} ended the meeting for everyone.`, 'info');
          teardownRoomSession(true);
          return;
        }

        if (type === 'error') {
          const errText = String(msg.message || 'Could not join meeting.');
          intentionalLeaveRef.current = true;
          toast(errText, 'error');
          teardownRoomSession(true);
        }
      };

      ws.onclose = () => {
        if (intentionalLeaveRef.current || phaseRef.current !== 'room') return;
        const target = activeJoinTargetRef.current;
        if (!target) return;
        setConnStatus('reconnecting');
        const delay = Math.min(8000, 1000 * 2 ** reconnectAttemptRef.current);
        reconnectAttemptRef.current += 1;
        reconnectTimerRef.current = setTimeout(() => {
          if (!intentionalLeaveRef.current && phaseRef.current === 'room') {
            connectRoomWebSocket(target.code, target.title, true);
          }
        }, delay);
      };

      ws.onerror = () => {
        // onclose handles reconnect
      };
    },
    [
      closeAllPeerConnections,
      closePeerConnection,
      createPeerConnection,
      flushPendingIce,
      initiateOfferIfDeterministic,
      rememberMeeting,
      recordPeerJoin,
      recordPeerLeave,
      school.code,
      sendWs,
      session.name,
      teardownRoomSession,
      toast,
      userRoleLabel,
    ],
  );

  const joinMeeting = useCallback(
    async (rawCode: string, title?: string) => {
      const code = normalizeMeetInput(rawCode);
      if (!code || code.length < 4) {
        toast('Please enter a valid Kirwa Meet code or link.', 'error');
        return;
      }
      await ensureLocalMedia();
      intentionalLeaveRef.current = false;
      activeJoinTargetRef.current = { code, title };
      setPhase('room');
      connectRoomWebSocket(code, title, false);
    },
    [connectRoomWebSocket, ensureLocalMedia, toast],
  );

  // Auto-open meeting when arriving via ?meet=<code> link
  useEffect(() => {
    if (!initialMeetCode) return;
    const code = normalizeMeetInput(initialMeetCode);
    onConsumeInitialCode?.();
    if (code) {
      setJoinCodeInput(code);
      void joinMeeting(code);
    }
  }, [initialMeetCode, joinMeeting, onConsumeInitialCode]);

  const createMeetingRoom = useCallback(
    async (joinNow: boolean) => {
      setCreatingRoom(true);
      try {
        const res = await fetch('/api/kirwa-meet/rooms', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: meetingTitleInput.trim() || `${school.profile.name} Meeting`,
            schoolCode: school.code,
            hostName: session.name,
          }),
        });
        if (!res.ok) {
          throw new Error('Could not create meeting room.');
        }
        const data = (await res.json()) as { room: MeetRoomSummary };
        const created = data.room;
        rememberMeeting({
          code: created.code,
          title: created.title,
          createdAt: created.createdAt,
          hostName: created.hostName,
        });
        setMeetingTitleInput('');
        if (joinNow) {
          await joinMeeting(created.code, created.title);
        } else {
          const shareUrl = `${window.location.origin}/?meet=${created.code}`;
          await navigator.clipboard?.writeText(shareUrl).catch(() => undefined);
          toast(`Meeting link created & copied (${created.code}).`, 'success');
          void fetchActiveRooms();
        }
      } catch (err) {
        toast(err instanceof Error ? err.message : 'Failed to create meeting.', 'error');
      } finally {
        setCreatingRoom(false);
      }
    },
    [fetchActiveRooms, joinMeeting, meetingTitleInput, rememberMeeting, school.code, school.profile.name, session.name, toast],
  );

  const handleLeaveCall = useCallback(() => {
    intentionalLeaveRef.current = true;
    finalizeAllAttendance();
    sendWs({ type: 'leave' });
    teardownRoomSession(true);
    void fetchActiveRooms();
  }, [fetchActiveRooms, finalizeAllAttendance, sendWs, teardownRoomSession]);

  const handleEndForAll = useCallback(() => {
    intentionalLeaveRef.current = true;
    finalizeAllAttendance();
    sendWs({ type: 'host:end' });
    teardownRoomSession(true);
    toast('Meeting ended for all participants.', 'info');
    void fetchActiveRooms();
  }, [fetchActiveRooms, finalizeAllAttendance, sendWs, teardownRoomSession, toast]);

  const toggleMic = () => {
    const nextMuted = !muted;
    setMuted(nextMuted);
    localCamStreamRef.current?.getAudioTracks().forEach((t) => { t.enabled = !nextMuted; });
    if (nextMuted) setSpeaking(false);
    sendWs({ type: 'state', muted: nextMuted, ...(nextMuted ? { speaking: false } : {}) });
  };

  const toggleCamera = () => {
    const nextOff = !videoOff;
    setVideoOff(nextOff);
    localCamStreamRef.current?.getVideoTracks().forEach((t) => { t.enabled = !nextOff; });
    sendWs({ type: 'state', videoOff: nextOff });
  };

  const toggleHandRaise = () => {
    const next = !handRaised;
    setHandRaised(next);
    sendWs({ type: 'state', handRaised: next });
  };

  const sendReaction = (emoji: string) => {
    sendWs({ type: 'reaction', emoji });
    setShowReactionsMenu(false);
  };

  const sendChatMessage = (e?: React.FormEvent) => {
    e?.preventDefault();
    const text = chatDraft.trim();
    if (!text) return;
    sendWs({ type: 'chat', text });
    setChatDraft('');
  };

  const copyText = async (text: string, kind: 'code' | 'link' | 'invite', label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedFlag(kind);
      toast(`${label} copied.`, 'success');
      setTimeout(() => setCopiedFlag((prev) => (prev === kind ? null : prev)), 2000);
    } catch {
      toast('Could not copy to clipboard.', 'error');
    }
  };

  const isHost = Boolean(selfId && roomInfo?.hostId === selfId);
  const peerList = useMemo(() => Object.values(peers), [peers]);
  const participantCount = peerList.length + 1;

  const sortedParticipants = useMemo(() => {
    const selfEntry = {
      id: selfId || 'self',
      name: session.name,
      role: userRoleLabel,
      muted,
      videoOff,
      handRaised,
      screenSharing,
      speaking,
      isSelf: true,
      isHost,
    };
    const remotes = peerList.map((p) => ({
      ...p,
      isSelf: false,
      isHost: Boolean(roomInfo?.hostId === p.id),
    }));
    return [selfEntry, ...remotes].sort((a, b) => {
      if (a.handRaised !== b.handRaised) return a.handRaised ? -1 : 1;
      if (a.isHost !== b.isHost) return a.isHost ? -1 : 1;
      if (a.isSelf !== b.isSelf) return a.isSelf ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }, [handRaised, isHost, muted, peerList, roomInfo?.hostId, screenSharing, selfId, session.name, speaking, userRoleLabel, videoOff]);

  // All tiles for the stage
  const allTiles = useMemo(() => {
    const selfTile = {
      id: selfId || 'self',
      stream: localDisplayStream,
      name: session.name,
      role: userRoleLabel,
      isSelf: true,
      isHost,
      muted,
      videoOff,
      handRaised,
      screenSharing,
      speaking,
    };
    const remoteTiles = peerList.map((p) => ({
      id: p.id,
      stream: remoteStreams[p.id] || null,
      name: p.name,
      role: p.role,
      isSelf: false,
      isHost: Boolean(roomInfo?.hostId === p.id),
      muted: p.muted,
      videoOff: p.videoOff,
      handRaised: p.handRaised,
      screenSharing: p.screenSharing,
      speaking: p.speaking,
    }));
    return [selfTile, ...remoteTiles];
  }, [handRaised, isHost, localDisplayStream, muted, peerList, remoteStreams, roomInfo?.hostId, screenSharing, selfId, session.name, speaking, userRoleLabel, videoOff]);

  // Determine spotlight tile (explicit pin takes precedence, otherwise active screen share)
  const spotlightTile = useMemo(() => {
    if (pinnedId) {
      const found = allTiles.find((t) => t.id === pinnedId);
      if (found) return found;
    }
    const presenter = allTiles.find((t) => t.screenSharing);
    return presenter || null;
  }, [allTiles, pinnedId]);

  const filmstripTiles = useMemo(
    () => (spotlightTile ? allTiles.filter((t) => t.id !== spotlightTile.id) : []),
    [allTiles, spotlightTile],
  );

  const gridClass = useMemo(() => {
    const n = allTiles.length;
    if (n <= 1) return 'grid-cols-1 max-w-4xl mx-auto';
    if (n === 2) return 'grid-cols-1 md:grid-cols-2';
    if (n <= 4) return 'grid-cols-1 sm:grid-cols-2';
    if (n <= 6) return 'grid-cols-2 lg:grid-cols-3';
    return 'grid-cols-2 md:grid-cols-3 xl:grid-cols-4';
  }, [allTiles.length]);

  const shareUrl = roomInfo ? `${window.location.origin}/?meet=${roomInfo.code}` : '';
  const inviteText = roomInfo
    ? `Join "${roomInfo.title}" on Kirwa Meet\nCode: ${roomInfo.code}\nLink: ${shareUrl}\nHost: ${roomInfo.hostName}`
    : '';

  // ==================== ACTIVE ROOM VIEW ====================
  if (phase === 'room') {
    return (
      <div className="fixed inset-0 z-50 flex flex-col bg-[#0F172A] text-white select-none">
        {/* Top slim bar */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-white/10 bg-[#0F172A] px-4 sm:px-5">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#1E3A8A] text-white">
              <Video className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="truncate font-display text-sm font-semibold text-white">
                  {roomInfo?.title || 'Kirwa Meet'}
                </h1>
                {roomInfo?.locked && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
                    <Lock className="h-2.5 w-2.5" />
                    Locked
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 text-[11px] text-slate-400">
                <button
                  type="button"
                  onClick={() => roomInfo && void copyText(roomInfo.code, 'code', 'Meeting code')}
                  className="inline-flex items-center gap-1 font-mono text-slate-300 transition-colors hover:text-white"
                >
                  <span>{roomInfo?.code || '...'}</span>
                  {copiedFlag === 'code' ? (
                    <Check className="h-3 w-3 text-[#5EEAD4]" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                </button>
                <span>·</span>
                <span className="tabular-nums">{participantCount} {participantCount === 1 ? 'person' : 'people'}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span
              className={`hidden text-xs font-medium sm:inline ${
                connStatus === 'connected'
                  ? 'text-[#5EEAD4]'
                  : connStatus === 'reconnecting'
                    ? 'text-amber-300'
                    : 'text-slate-400'
              }`}
            >
              {connStatus === 'connected'
                ? 'Connected'
                : connStatus === 'reconnecting'
                  ? 'Reconnecting...'
                  : 'Connecting...'}
            </span>
            <span className="rounded-lg bg-white/8 px-2.5 py-1 font-mono text-xs font-medium tabular-nums text-slate-200">
              {formatDuration(elapsedSeconds)}
            </span>
          </div>
        </header>

        {/* Main stage + optional right drawer */}
        <div className="relative flex min-h-0 flex-1 overflow-hidden">
          <main className="relative flex min-w-0 flex-1 flex-col p-3 sm:p-4">
            {/* Floating emoji reactions */}
            <div className="pointer-events-none absolute inset-0 z-20 overflow-hidden">
              {reactions.map((r) => (
                <div
                  key={r.id}
                  style={{ left: `${r.offsetPct}%` }}
                  className="animate-bounce absolute bottom-8 flex flex-col items-center"
                >
                  <span className="text-3xl drop-shadow-md">{r.emoji}</span>
                  <span className="mt-1 rounded-full bg-[#0F172A]/80 px-2 py-0.5 text-[10px] font-medium text-white backdrop-blur-sm">
                    {r.senderName.split(' ')[0]}
                  </span>
                </div>
              ))}
            </div>

            {spotlightTile ? (
              <div className="flex min-h-0 flex-1 flex-col gap-3 lg:flex-row">
                <div className="min-h-0 flex-1">
                  <VideoTile
                    stream={spotlightTile.stream}
                    name={spotlightTile.name}
                    role={spotlightTile.role}
                    isSelf={spotlightTile.isSelf}
                    isHost={spotlightTile.isHost}
                    muted={spotlightTile.muted}
                    videoOff={spotlightTile.videoOff}
                    handRaised={spotlightTile.handRaised}
                    screenSharing={spotlightTile.screenSharing}
                    speaking={spotlightTile.speaking}
                    pinned={pinnedId === spotlightTile.id}
                    onTogglePin={() => setPinnedId((p) => (p === spotlightTile.id ? null : spotlightTile.id))}
                  />
                </div>
                {filmstripTiles.length > 0 && (
                  <div className="flex gap-2.5 overflow-x-auto pb-1 lg:w-60 lg:flex-col lg:overflow-y-auto lg:overflow-x-hidden lg:pb-0">
                    {filmstripTiles.map((tile) => (
                      <div key={tile.id} className="w-44 shrink-0 lg:h-32 lg:w-full">
                        <VideoTile
                          compact
                          stream={tile.stream}
                          name={tile.name}
                          role={tile.role}
                          isSelf={tile.isSelf}
                          isHost={tile.isHost}
                          muted={tile.muted}
                          videoOff={tile.videoOff}
                          handRaised={tile.handRaised}
                          screenSharing={tile.screenSharing}
                          speaking={tile.speaking}
                          pinned={pinnedId === tile.id}
                          onTogglePin={() => setPinnedId((p) => (p === tile.id ? null : tile.id))}
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className={`grid min-h-0 flex-1 auto-rows-fr gap-3 ${gridClass}`}>
                {allTiles.map((tile) => (
                  <VideoTile
                    key={tile.id}
                    stream={tile.stream}
                    name={tile.name}
                    role={tile.role}
                    isSelf={tile.isSelf}
                    isHost={tile.isHost}
                    muted={tile.muted}
                    videoOff={tile.videoOff}
                    handRaised={tile.handRaised}
                    screenSharing={tile.screenSharing}
                    speaking={tile.speaking}
                    pinned={pinnedId === tile.id}
                    onTogglePin={() => setPinnedId((p) => (p === tile.id ? null : tile.id))}
                  />
                ))}
              </div>
            )}
          </main>

          {/* Slide-over drawer */}
          {drawerTab && (
            <aside className="absolute inset-y-0 right-0 z-30 flex w-full max-w-[340px] flex-col border-l border-white/10 bg-[#111C31] shadow-2xl sm:static sm:w-[330px] sm:shrink-0 sm:shadow-none">
              <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
                <div className="flex items-center gap-1 rounded-lg bg-white/5 p-1">
                  {(['people', 'chat', 'info'] as const).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setDrawerTab(tab)}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium capitalize transition-colors ${
                        drawerTab === tab
                          ? 'bg-[#1E3A8A] text-white'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      {tab}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setDrawerTab(null)}
                  className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-white/10 hover:text-white"
                  aria-label="Close panel"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* People tab */}
              {drawerTab === 'people' && (
                <div className="flex min-h-0 flex-1 flex-col">
                  {isHost && (
                    <div className="space-y-2 border-b border-white/10 p-3.5">
                      <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                        <Shield className="h-3 w-3 text-[#5EEAD4]" />
                        Host controls
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => sendWs({ type: 'host:muteAll' })}
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/12 bg-white/5 px-2.5 py-2 text-xs font-medium text-white transition-colors hover:bg-white/10 whitespace-nowrap"
                        >
                          <VolumeX className="h-3.5 w-3.5" />
                          Mute all
                        </button>
                        <button
                          type="button"
                          onClick={() => sendWs({ type: 'host:toggleLock' })}
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/12 bg-white/5 px-2.5 py-2 text-xs font-medium text-white transition-colors hover:bg-white/10 whitespace-nowrap"
                        >
                          {roomInfo?.locked ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
                          {roomInfo?.locked ? 'Unlock' : 'Lock room'}
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={handleEndForAll}
                        className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-rose-600/90 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-rose-600"
                      >
                        <PhoneOff className="h-3.5 w-3.5" />
                        End meeting for everyone
                      </button>
                    </div>
                  )}

                  <div className="flex-1 space-y-1.5 overflow-y-auto p-3.5">
                    <p className="mb-2 text-[11px] font-medium text-slate-400">
                      In meeting ({participantCount})
                    </p>
                    {sortedParticipants.map((p) => (
                      <div
                        key={p.id}
                        className="flex items-center justify-between gap-2 rounded-xl bg-white/5 px-3 py-2"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <div
                            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white ${avatarTone(p.name)}`}
                          >
                            {getInitials(p.name)}
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-xs font-medium text-white">
                              {p.name}
                              {p.isSelf ? ' (You)' : ''}
                            </p>
                            <p className="truncate text-[11px] text-slate-400">
                              {p.isHost ? 'Host · ' : ''}{p.role}
                            </p>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5 text-slate-300">
                          {p.handRaised && <Hand className="h-3.5 w-3.5 text-amber-400" />}
                          {p.screenSharing && <MonitorUp className="h-3.5 w-3.5 text-[#5EEAD4]" />}
                          {p.muted ? (
                            <MicOff className="h-3.5 w-3.5 text-rose-400" />
                          ) : (
                            <Mic className="h-3.5 w-3.5 text-slate-300" />
                          )}
                          <button
                            type="button"
                            onClick={() => setPinnedId((cur) => (cur === p.id ? null : p.id))}
                            title={pinnedId === p.id ? 'Unpin' : 'Pin'}
                            className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white"
                          >
                            {pinnedId === p.id ? (
                              <PinOff className="h-3.5 w-3.5 text-[#5EEAD4]" />
                            ) : (
                              <Pin className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Chat tab */}
              {drawerTab === 'chat' && (
                <div className="flex min-h-0 flex-1 flex-col">
                  <div className="flex-1 space-y-3 overflow-y-auto p-4 select-text">
                    {messages.length === 0 ? (
                      <div className="flex h-full flex-col items-center justify-center text-center text-xs text-slate-400">
                        <MessageSquare className="mb-2 h-6 w-6 text-slate-500" />
                        <p>Messages sent here are visible to everyone in the meeting.</p>
                      </div>
                    ) : (
                      messages.map((m) => {
                        const mine = m.senderId === selfId;
                        return (
                          <div key={m.id} className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                            <div className="mb-1 flex items-center gap-1.5 text-[10px] text-slate-400">
                              <span className="font-medium text-slate-300">
                                {mine ? 'You' : m.senderName}
                              </span>
                              <span>·</span>
                              <span className="tabular-nums">{formatClockTime(m.at)}</span>
                            </div>
                            <div
                              className={`max-w-[85%] rounded-2xl px-3 py-2 text-xs leading-relaxed break-words ${
                                mine ? 'bg-[#1E3A8A] text-white' : 'bg-white/10 text-slate-100'
                              }`}
                            >
                              {m.text}
                            </div>
                          </div>
                        );
                      })
                    )}
                    <div ref={chatEndRef} />
                  </div>
                  <form onSubmit={sendChatMessage} className="border-t border-white/10 p-3">
                    <div className="flex items-center gap-2 rounded-xl bg-white/8 px-3 py-1.5 ring-1 ring-white/10 focus-within:ring-[#14B8A6]">
                      <input
                        type="text"
                        value={chatDraft}
                        onChange={(e) => setChatDraft(e.target.value)}
                        placeholder="Send a message..."
                        maxLength={1000}
                        className="min-w-0 flex-1 bg-transparent py-1 text-xs text-white placeholder:text-slate-400 focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={!chatDraft.trim()}
                        aria-label="Send message"
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#1E3A8A] text-white transition-colors hover:bg-[#0E7E92] disabled:opacity-40"
                      >
                        <Send className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </form>
                </div>
              )}

              {/* Info tab */}
              {drawerTab === 'info' && (
                <div className="flex-1 space-y-4 overflow-y-auto p-4 select-text">
                  <div>
                    <p className="text-[11px] font-medium text-slate-400">Joining info</p>
                    <p className="mt-1 font-display text-sm font-semibold text-white">
                      {roomInfo?.title || 'Kirwa Meet'}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-400">
                      Host: {roomInfo?.hostName || session.name}
                    </p>
                  </div>

                  <div className="rounded-xl bg-white/5 p-3 ring-1 ring-white/10">
                    <p className="text-[11px] text-slate-400">Meeting code</p>
                    <div className="mt-1 flex items-center justify-between gap-2">
                      <span className="font-mono text-sm font-semibold text-white">{roomInfo?.code}</span>
                      <button
                        type="button"
                        onClick={() => roomInfo && void copyText(roomInfo.code, 'code', 'Meeting code')}
                        className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1 text-xs font-medium text-white hover:bg-white/15"
                      >
                        {copiedFlag === 'code' ? <Check className="h-3 w-3 text-[#5EEAD4]" /> : <Copy className="h-3 w-3" />}
                        Copy
                      </button>
                    </div>
                  </div>

                  <div className="rounded-xl bg-white/5 p-3 ring-1 ring-white/10">
                    <p className="text-[11px] text-slate-400">Shareable link</p>
                    <p className="mt-1 break-all text-xs text-slate-200">{shareUrl}</p>
                    <button
                      type="button"
                      onClick={() => void copyText(shareUrl, 'link', 'Meeting link')}
                      className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#1E3A8A] px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-[#0E7E92]"
                    >
                      {copiedFlag === 'link' ? <Check className="h-3.5 w-3.5" /> : <Link2 className="h-3.5 w-3.5" />}
                      Copy meeting link
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => void copyText(inviteText, 'invite', 'WhatsApp / SMS invite')}
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2.5 text-xs font-medium text-white transition-colors hover:bg-white/10"
                  >
                    {copiedFlag === 'invite' ? <Check className="h-3.5 w-3.5 text-[#5EEAD4]" /> : <Share2 className="h-3.5 w-3.5" />}
                    Copy WhatsApp / SMS invite
                  </button>
                </div>
              )}
            </aside>
          )}
        </div>

        {/* Bottom Controls Bar */}
        <footer className="relative flex shrink-0 items-center justify-center border-t border-white/10 bg-[#0F172A] px-3 py-3 sm:px-5">
          <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-2.5">
            {/* Mic */}
            <button
              type="button"
              onClick={toggleMic}
              title={muted ? 'Turn on microphone' : 'Mute microphone'}
              aria-label={muted ? 'Turn on microphone' : 'Mute microphone'}
              className={`flex h-11 w-11 items-center justify-center rounded-full transition-colors ${
                muted
                  ? 'bg-rose-600 text-white hover:bg-rose-500'
                  : 'bg-[#1E293B] text-white hover:bg-[#334155]'
              }`}
            >
              {muted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
            </button>

            {/* Camera */}
            <button
              type="button"
              onClick={toggleCamera}
              title={videoOff ? 'Turn on camera' : 'Turn off camera'}
              aria-label={videoOff ? 'Turn on camera' : 'Turn off camera'}
              className={`flex h-11 w-11 items-center justify-center rounded-full transition-colors ${
                videoOff
                  ? 'bg-rose-600 text-white hover:bg-rose-500'
                  : 'bg-[#1E293B] text-white hover:bg-[#334155]'
              }`}
            >
              {videoOff ? <VideoOff className="h-5 w-5" /> : <Video className="h-5 w-5" />}
            </button>

            {/* Screen Share */}
            <button
              type="button"
              onClick={() => void toggleScreenShare()}
              title={screenSharing ? 'Stop presenting' : 'Present screen'}
              aria-label={screenSharing ? 'Stop presenting' : 'Present screen'}
              className={`flex h-11 w-11 items-center justify-center rounded-full transition-colors ${
                screenSharing
                  ? 'bg-[#1E3A8A] text-white hover:bg-[#0E7E92]'
                  : 'bg-[#1E293B] text-white hover:bg-[#334155]'
              }`}
            >
              {screenSharing ? <MonitorOff className="h-5 w-5" /> : <MonitorUp className="h-5 w-5" />}
            </button>

            {/* Raise Hand */}
            <button
              type="button"
              onClick={toggleHandRaise}
              title={handRaised ? 'Lower hand' : 'Raise hand'}
              aria-label={handRaised ? 'Lower hand' : 'Raise hand'}
              className={`flex h-11 w-11 items-center justify-center rounded-full transition-colors ${
                handRaised
                  ? 'bg-[#F59E0B] text-[#0F172A] hover:bg-[#FBBF24]'
                  : 'bg-[#1E293B] text-white hover:bg-[#334155]'
              }`}
            >
              <Hand className="h-5 w-5" />
            </button>

            {/* Reactions */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setShowReactionsMenu((v) => !v);
                  setShowLeaveMenu(false);
                }}
                title="Send reaction"
                aria-label="Send reaction"
                className={`flex h-11 w-11 items-center justify-center rounded-full transition-colors ${
                  showReactionsMenu
                    ? 'bg-[#1E3A8A] text-white'
                    : 'bg-[#1E293B] text-white hover:bg-[#334155]'
                }`}
              >
                <Smile className="h-5 w-5" />
              </button>
              {showReactionsMenu && (
                <div className="absolute bottom-14 left-1/2 z-40 flex -translate-x-1/2 items-center gap-1 rounded-full border border-white/15 bg-[#1E293B] p-1.5 shadow-xl">
                  {REACTION_EMOJIS.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => sendReaction(emoji)}
                      className="flex h-9 w-9 items-center justify-center rounded-full text-lg transition-transform hover:scale-115 hover:bg-white/10"
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="mx-1 hidden h-6 w-px bg-white/15 sm:block" />

            {/* People */}
            <button
              type="button"
              onClick={() => setDrawerTab((t) => (t === 'people' ? null : 'people'))}
              title="People"
              aria-label="People"
              className={`relative flex h-11 items-center justify-center gap-1.5 rounded-full px-3.5 transition-colors ${
                drawerTab === 'people'
                  ? 'bg-[#1E3A8A] text-white'
                  : 'bg-[#1E293B] text-white hover:bg-[#334155]'
              }`}
            >
              <Users className="h-4.5 w-4.5" />
              <span className="text-xs font-medium tabular-nums">{participantCount}</span>
            </button>

            {/* Chat */}
            <button
              type="button"
              onClick={() => setDrawerTab((t) => (t === 'chat' ? null : 'chat'))}
              title="Meeting chat"
              aria-label="Meeting chat"
              className={`relative flex h-11 w-11 items-center justify-center rounded-full transition-colors ${
                drawerTab === 'chat'
                  ? 'bg-[#1E3A8A] text-white'
                  : 'bg-[#1E293B] text-white hover:bg-[#334155]'
              }`}
            >
              <MessageSquare className="h-4.5 w-4.5" />
              {unreadChat > 0 && drawerTab !== 'chat' && (
                <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-semibold text-white tabular-nums">
                  {unreadChat > 9 ? '9+' : unreadChat}
                </span>
              )}
            </button>

            {/* Info */}
            <button
              type="button"
              onClick={() => setDrawerTab((t) => (t === 'info' ? null : 'info'))}
              title="Meeting details"
              aria-label="Meeting details"
              className={`flex h-11 w-11 items-center justify-center rounded-full transition-colors ${
                drawerTab === 'info'
                  ? 'bg-[#1E3A8A] text-white'
                  : 'bg-[#1E293B] text-white hover:bg-[#334155]'
              }`}
            >
              <Info className="h-4.5 w-4.5" />
            </button>

            {/* Leave / End */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  if (isHost) {
                    setShowLeaveMenu((v) => !v);
                    setShowReactionsMenu(false);
                  } else {
                    handleLeaveCall();
                  }
                }}
                title={isHost ? 'Leave or end meeting' : 'Leave call'}
                aria-label={isHost ? 'Leave or end meeting' : 'Leave call'}
                className="flex h-11 items-center justify-center gap-2 rounded-full bg-rose-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-rose-500 whitespace-nowrap"
              >
                <PhoneOff className="h-4.5 w-4.5" />
                <span className="hidden sm:inline">{isHost ? 'End' : 'Leave'}</span>
              </button>

              {isHost && showLeaveMenu && (
                <div className="absolute bottom-14 right-0 z-40 w-52 space-y-1.5 rounded-2xl border border-white/15 bg-[#1E293B] p-2 shadow-2xl">
                  <button
                    type="button"
                    onClick={handleLeaveCall}
                    className="flex w-full items-center justify-center rounded-xl bg-white/10 px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-white/15"
                  >
                    Leave call only
                  </button>
                  <button
                    type="button"
                    onClick={handleEndForAll}
                    className="flex w-full items-center justify-center rounded-xl bg-rose-600 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-rose-500"
                  >
                    End meeting for everyone
                  </button>
                </div>
              )}
            </div>
          </div>
        </footer>
      </div>
    );
  }

  // ==================== LOBBY VIEW ====================
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        {/* Left column: Actions & Rooms */}
        <div className="space-y-5 lg:col-span-7">
          <div>
            <h1 className="font-display text-2xl font-semibold tracking-tight text-[#111827] sm:text-3xl">
              Kirwa Meet
            </h1>
            <p className="mt-1.5 text-sm text-slate-600">
              Instant video meetings, screen sharing, and live chat for staff, learners, and parents at {school.profile.name}.
            </p>
          </div>

          {/* Start / Join Card */}
          <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_3px_rgba(11,29,46,0.04)] space-y-4">
            <div>
              <label htmlFor="meet-title" className="block text-xs font-medium text-slate-600">
                Meeting title (optional)
              </label>
              <input
                id="meet-title"
                type="text"
                value={meetingTitleInput}
                onChange={(e) => setMeetingTitleInput(e.target.value)}
                placeholder="e.g. Form 3 Staff Briefing or Parent Consultation"
                maxLength={80}
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3.5 py-2.5 text-sm text-[#111827] placeholder:text-slate-400 focus:border-[#1E3A8A] focus:bg-white focus:ring-2 focus:ring-[#1E3A8A]/15 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={creatingRoom}
                onClick={() => void createMeetingRoom(true)}
                className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-[#1E3A8A] px-5 py-2.5 text-sm font-medium text-white shadow-sm transition-colors hover:bg-[#095A69] disabled:opacity-60 whitespace-nowrap"
              >
                <Video className="h-4 w-4" />
                {creatingRoom ? 'Starting...' : 'New Meeting'}
              </button>
              <button
                type="button"
                disabled={creatingRoom}
                onClick={() => void createMeetingRoom(false)}
                className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-[#111827] transition-colors hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap"
              >
                <Link2 className="h-4 w-4 text-slate-500" />
                Create link for later
              </button>
            </div>

            <div className="border-t border-slate-100 pt-4">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void joinMeeting(joinCodeInput);
                }}
                className="flex flex-col gap-2.5 sm:flex-row"
              >
                <input
                  type="text"
                  value={joinCodeInput}
                  onChange={(e) => setJoinCodeInput(e.target.value)}
                  placeholder="Enter a meeting code or ?meet= link"
                  className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-[#111827] placeholder:text-slate-400 focus:border-[#1E3A8A] focus:ring-2 focus:ring-[#1E3A8A]/15 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!joinCodeInput.trim()}
                  className="inline-flex min-h-[42px] items-center justify-center rounded-xl bg-[#111827] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#132C44] disabled:opacity-40 whitespace-nowrap"
                >
                  Join
                </button>
              </form>
            </div>
          </div>

          {/* Active Live Rooms */}
          <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_3px_rgba(11,29,46,0.04)]">
            <div className="flex items-center justify-between gap-2 pb-3">
              <div>
                <h2 className="font-display text-sm font-semibold text-[#111827]">
                  Live school meetings
                </h2>
                <p className="text-xs text-slate-500">
                  Open sessions currently hosted under {school.code}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void fetchActiveRooms()}
                disabled={loadingRooms}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingRooms ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </div>

            {activeRooms.length === 0 ? (
              <p className="rounded-xl bg-[#F8FAFC] px-4 py-5 text-center text-xs text-slate-500">
                No active meetings right now. Click New Meeting to start one.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {activeRooms.map((r) => (
                  <div key={r.code} className="flex items-center justify-between gap-3 py-3 first:pt-1 last:pb-0">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="truncate text-sm font-medium text-[#111827]">{r.title}</p>
                        {r.locked && <Lock className="h-3.5 w-3.5 shrink-0 text-amber-600" />}
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500">
                        <span className="font-mono text-slate-600">{r.code}</span>
                        {' · '}Host: {r.hostName}
                        {' · '}
                        <span className="tabular-nums">{r.participantCount} in call</span>
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={r.locked}
                      onClick={() => void joinMeeting(r.code, r.title)}
                      className="shrink-0 rounded-xl bg-[#1E3A8A] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-[#095A69] disabled:bg-slate-200 disabled:text-slate-500 whitespace-nowrap"
                    >
                      {r.locked ? 'Locked' : 'Join'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Saved / Recent Meetings */}
          {savedMeetings.length > 0 && (
            <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_3px_rgba(11,29,46,0.04)]">
              <h2 className="font-display text-sm font-semibold text-[#111827]">
                Recent & saved links
              </h2>
              <div className="mt-2 divide-y divide-slate-100">
                {savedMeetings.map((m) => (
                  <div key={m.code} className="flex items-center justify-between gap-3 py-2.5 last:pb-0">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-[#111827]">{m.title}</p>
                      <p className="text-xs text-slate-500">
                        <span className="font-mono">{m.code}</span> · {m.hostName}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          void copyText(
                            `${window.location.origin}/?meet=${m.code}`,
                            'link',
                            'Invite link',
                          )
                        }
                        title="Copy invite link"
                        className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void joinMeeting(m.code, m.title)}
                        className="rounded-lg border border-[#1E3A8A]/30 bg-[#1E3A8A]/5 px-3 py-1.5 text-xs font-medium text-[#1E3A8A] hover:bg-[#1E3A8A]/10 whitespace-nowrap"
                      >
                        Rejoin
                      </button>
                      <button
                        type="button"
                        onClick={() => persistSavedMeetings(savedMeetings.filter((x) => x.code !== m.code))}
                        title="Remove from list"
                        className="rounded-lg p-2 text-slate-400 hover:bg-slate-50 hover:text-rose-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Schedule Meeting & Timetable Quick-Fill */}
          <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_3px_rgba(11,29,46,0.04)]">
            <div className="flex items-center gap-2 mb-3">
              <Calendar className="h-4 w-4 text-[#1E3A8A]" />
              <h2 className="font-display text-sm font-semibold text-[#111827]">
                Schedule a Meeting
              </h2>
            </div>
            <form onSubmit={handleScheduleMeeting} className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <input
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-[#111827] sm:col-span-2"
                placeholder="Meeting title (e.g. Form 4 Mathematics Revision)"
                value={schedTitle}
                onChange={(e) => setSchedTitle(e.target.value)}
              />
              <input
                type="date"
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-[#111827]"
                value={schedDate}
                onChange={(e) => setSchedDate(e.target.value)}
                required
              />
              <input
                type="time"
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-[#111827]"
                value={schedTime}
                onChange={(e) => setSchedTime(e.target.value)}
                required
              />
              <select
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-[#111827]"
                value={schedClass}
                onChange={(e) => setSchedClass(e.target.value)}
              >
                <option value="">All School / Staff</option>
                {Object.keys(school.classes || {}).map((cn) => (
                  <option key={cn} value={cn}>
                    {cn}
                  </option>
                ))}
              </select>
              <input
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-[#111827]"
                placeholder="Subject (optional)"
                value={schedSubject}
                onChange={(e) => setSchedSubject(e.target.value)}
              />
              <button
                type="submit"
                className="sm:col-span-2 rounded-xl bg-[#1E3A8A] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#095A69] cursor-pointer"
              >
                Schedule & Save Invite Link
              </button>
            </form>

            {school.timetable.length > 0 && (
              <div className="mt-3 pt-3 border-t border-slate-100">
                <p className="text-[11px] font-medium text-slate-500 mb-1.5">
                  Quick-fill from Timetable:
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {school.timetable.slice(0, 4).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setSchedTitle(`${t.className} ${t.subject} (${t.day} ${t.period})`);
                        setSchedClass(t.className);
                        setSchedSubject(t.subject);
                      }}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                    >
                      {t.className} · {t.subject}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {scheduledMeetings.length > 0 && (
              <div className="mt-4 divide-y divide-slate-100 border-t border-slate-100 pt-2">
                {scheduledMeetings.map((sm) => (
                  <div key={sm.id} className="flex items-center justify-between gap-2 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-[#111827]">{sm.title}</p>
                      <p className="text-[11px] text-slate-500">
                        {sm.date} at {sm.time} · <span className="font-mono">{sm.code}</span>
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          void copyText(
                            `${window.location.origin}/?meet=${sm.code}`,
                            'link',
                            'Scheduled invite link',
                          )
                        }
                        className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 cursor-pointer"
                        title="Copy Invite"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void joinMeeting(sm.code, sm.title)}
                        className="rounded-lg bg-[#1E3A8A]/10 px-2.5 py-1 text-[11px] font-semibold text-[#1E3A8A] hover:bg-[#1E3A8A]/20 cursor-pointer"
                      >
                        Start / Join
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          persistScheduled(scheduledMeetings.filter((x) => x.id !== sm.id))
                        }
                        className="rounded-lg p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                        title="Delete"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Automatic Attendance Log */}
          <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_3px_rgba(11,29,46,0.04)]">
            <div className="flex items-center justify-between gap-2 mb-2">
              <div>
                <h2 className="font-display text-sm font-semibold text-[#111827]">
                  Auto-Attendance Log ({attendanceLogs.length})
                </h2>
                <p className="text-[11px] text-slate-500">
                  Tracks join time, leave time, and duration for every participant.
                </p>
              </div>
              <button
                type="button"
                onClick={exportAttendanceCsv}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </button>
            </div>
            {attendanceLogs.length === 0 ? (
              <p className="rounded-xl bg-[#F8FAFC] px-4 py-4 text-center text-xs text-slate-500">
                Attendance records will appear automatically once participants join a call.
              </p>
            ) : (
              <div className="max-h-52 overflow-auto rounded-xl border border-slate-100">
                <table className="w-full text-left text-[11px]">
                  <thead className="bg-slate-50 text-slate-600 sticky top-0">
                    <tr>
                      <th className="px-2.5 py-1.5">Participant</th>
                      <th className="px-2.5 py-1.5">Meeting</th>
                      <th className="px-2.5 py-1.5">Joined</th>
                      <th className="px-2.5 py-1.5 text-right">Duration</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {attendanceLogs.slice(0, 30).map((a) => (
                      <tr key={a.id}>
                        <td className="px-2.5 py-1.5 font-medium text-[#111827]">
                          {a.peerName}{' '}
                          <span className="text-[10px] text-slate-400">({a.role})</span>
                        </td>
                        <td className="px-2.5 py-1.5 text-slate-600 truncate max-w-[140px]">
                          {a.roomTitle}
                        </td>
                        <td className="px-2.5 py-1.5 text-slate-500">
                          {formatClockTime(a.joinedAt)}
                        </td>
                        <td className="px-2.5 py-1.5 text-right font-mono text-slate-700">
                          {a.durationMinutes ? `${a.durationMinutes} min` : 'In call'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Right column: Pre-call camera & mic preview */}
        <div className="lg:col-span-5">
          <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_3px_rgba(11,29,46,0.04)]">
            <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-[#0F172A]">
              <video
                ref={previewVideoRef}
                autoPlay
                playsInline
                muted
                className={`h-full w-full scale-x-[-1] object-cover transition-opacity duration-150 ${
                  !videoOff && previewReady ? 'opacity-100' : 'opacity-0'
                }`}
              />
              {(videoOff || !previewReady) && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#0F172A] text-white">
                  <div
                    className={`flex h-20 w-20 items-center justify-center rounded-full font-display text-2xl font-semibold ${avatarTone(session.name)}`}
                  >
                    {getInitials(session.name)}
                  </div>
                  <p className="mt-3 text-xs text-slate-300">
                    {videoOff ? 'Camera is off' : 'Checking camera...'}
                  </p>
                </div>
              )}

              <div className="absolute top-3 left-3 rounded-lg bg-[#0F172A]/75 px-2.5 py-1 text-xs font-medium text-white backdrop-blur-sm">
                {session.name}
              </div>

              <div className="absolute inset-x-0 bottom-3 flex items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => setMuted((m) => !m)}
                  aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}
                  className={`flex h-11 w-11 items-center justify-center rounded-full transition-colors shadow-md ${
                    muted
                      ? 'bg-rose-600 text-white hover:bg-rose-500'
                      : 'bg-[#0F172A]/80 text-white ring-1 ring-white/25 backdrop-blur-sm hover:bg-[#1E293B]'
                  }`}
                >
                  {muted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
                </button>
                <button
                  type="button"
                  onClick={() => setVideoOff((v) => !v)}
                  aria-label={videoOff ? 'Turn on camera' : 'Turn off camera'}
                  className={`flex h-11 w-11 items-center justify-center rounded-full transition-colors shadow-md ${
                    videoOff
                      ? 'bg-rose-600 text-white hover:bg-rose-500'
                      : 'bg-[#0F172A]/80 text-white ring-1 ring-white/25 backdrop-blur-sm hover:bg-[#1E293B]'
                  }`}
                >
                  {videoOff ? <VideoOff className="h-5 w-5" /> : <Video className="h-5 w-5" />}
                </button>
              </div>
            </div>

            <div className="mt-3 flex items-center justify-between gap-2 text-xs text-slate-600">
              <span>Joining as <strong className="font-medium text-[#111827]">{userRoleLabel}</strong></span>
              <span className="text-slate-400">
                {muted ? 'Mic off' : 'Mic ready'} · {videoOff ? 'Cam off' : 'Cam ready'}
              </span>
            </div>

            {deviceNotice && (
              <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-800">
                {deviceNotice}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

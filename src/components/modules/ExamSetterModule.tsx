import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  CheckSquare,
  Download,
  FileText,
  Printer,
  RefreshCw,
  Smartphone,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { generateLocalExamPaper } from '../../lib/localExamGenerator';
import { getAccessibleClasses } from '../../lib/storage';
import { ROLE_LABELS, SchoolData, SessionIdentity, TERMS } from '../../types/kirwa';
import { Button, Field, PageHeader, Panel, inputCls, selectCls, useUI } from '../UI';

interface ExamSetterModuleProps {
  school: SchoolData;
  session: SessionIdentity;
}

interface ExamTable {
  caption?: string;
  headers: string[];
  rows: string[][];
}

interface ExamGraphPoint {
  x: number;
  y: number;
}

interface ExamGraphSeries {
  label: string;
  color?: string;
  points: ExamGraphPoint[];
}

interface ExamGraph {
  kind: 'line' | 'parabola' | 'velocity_time' | 'titration' | 'bar' | 'scatter';
  title: string;
  xLabel: string;
  yLabel: string;
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  showGrid?: boolean;
  series: ExamGraphSeries[];
}

interface ExamDiagram {
  kind:
    | 'triangle'
    | 'circle'
    | 'rectangle'
    | 'circuit'
    | 'beaker_setup'
    | 'wave'
    | 'ray_diagram'
    | 'cell'
    | 'number_line'
    | 'bar_model';
  title: string;
  caption?: string;
  labels: string[];
}

interface ExamSubPart {
  label: string;
  text: string;
  marks: number;
  lines?: number;
}

interface ExamQuestion {
  number: string;
  marks: number;
  type: 'mcq' | 'structured';
  prompt: string;
  options?: string[];
  subParts?: ExamSubPart[];
  lines?: number;
  table?: ExamTable;
  graph?: ExamGraph;
  diagram?: ExamDiagram;
  markingGuide: string;
}

interface ExamSection {
  name: string;
  instructions?: string;
  questions: ExamQuestion[];
}

interface GeneratedExam {
  id: string;
  createdAt: string;
  title: string;
  subject: string;
  className: string;
  curriculum: 'CBC' | '844';
  term: string;
  duration: string;
  totalMarks: number;
  instructions: string[];
  sections: ExamSection[];
  engineUsed: 'gemini' | 'local';
  modelUsed: string;
}

const TEACHER_ROLES = new Set(['HOE', 'HOS', 'PRINCIPAL', 'DEPUTY', 'HOD', 'CT', 'TR']);
const COMMON_SUBJECTS = [
  'Mathematics',
  'Physics',
  'Chemistry',
  'Biology',
  'English',
  'Kiswahili',
  'History & Citizenship',
  'Geography',
  'CRE',
  'Business Studies',
  'Agriculture',
  'Computer Studies',
  'Integrated Science',
  'Social Studies',
];

function storageKey(schoolCode: string): string {
  return `kirwa_ai_exams_${String(schoolCode || 'SCHOOL').toUpperCase()}`;
}

function loadSavedExams(schoolCode: string): GeneratedExam[] {
  try {
    const raw = localStorage.getItem(storageKey(schoolCode));
    return raw ? (JSON.parse(raw) as GeneratedExam[]) : [];
  } catch {
    return [];
  }
}

function saveExams(schoolCode: string, list: GeneratedExam[]) {
  try {
    localStorage.setItem(storageKey(schoolCode), JSON.stringify(list.slice(0, 20)));
  } catch {
    // ignore storage quota errors
  }
}

// ==================== VECTOR GRAPH RENDERER ====================
function ExamGraphSVG({ graph }: { graph: ExamGraph }) {
  const W = 440;
  const H = 250;
  const padL = 54;
  const padR = 24;
  const padT = 30;
  const padB = 46;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const series = Array.isArray(graph.series) ? graph.series : [];
  const allPts = series.flatMap((s) => (Array.isArray(s.points) ? s.points : []));

  const xMin = Number.isFinite(graph.xMin) ? graph.xMin : 0;
  const xMaxRaw = Number.isFinite(graph.xMax) ? graph.xMax : 10;
  const xMax = xMaxRaw > xMin ? xMaxRaw : xMin + 10;
  const yMin = Number.isFinite(graph.yMin) ? graph.yMin : 0;
  const yMaxRaw = Number.isFinite(graph.yMax) ? graph.yMax : 10;
  const yMax = yMaxRaw > yMin ? yMaxRaw : yMin + 10;

  const mapX = (x: number) => padL + ((Math.max(xMin, Math.min(xMax, x)) - xMin) / (xMax - xMin)) * plotW;
  const mapY = (y: number) => padT + plotH - ((Math.max(yMin, Math.min(yMax, y)) - yMin) / (yMax - yMin)) * plotH;

  const xTicks = Array.from({ length: 6 }, (_, i) => xMin + ((xMax - xMin) * i) / 5);
  const yTicks = Array.from({ length: 6 }, (_, i) => yMin + ((yMax - yMin) * i) / 5);
  const fmt = (n: number) => (Math.abs(n) >= 100 ? Math.round(n).toString() : Number(n.toFixed(1)).toString());
  const palette = ['#1E3A8A', '#1D4ED8', '#B45309', '#0F6B46'];

  const isBar = graph.kind === 'bar';

  return (
    <figure className="my-3 inline-block max-w-full rounded-xl border border-slate-300 bg-white p-2.5 print-avoid-break">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full max-w-[440px]"
        role="img"
        aria-label={graph.title || 'Examination graph'}
      >
        {/* Title */}
        <text x={W / 2} y="16" textAnchor="middle" fontSize="11.5" fontWeight="700" fill="#111827">
          {graph.title}
        </text>

        {/* Gridlines */}
        {graph.showGrid !== false && (
          <g stroke="#CBD5E1" strokeWidth="0.7" strokeDasharray="3 3">
            {xTicks.map((t, i) => (
              <line key={`xg-${i}`} x1={mapX(t)} y1={padT} x2={mapX(t)} y2={padT + plotH} />
            ))}
            {yTicks.map((t, i) => (
              <line key={`yg-${i}`} x1={padL} y1={mapY(t)} x2={padL + plotW} y2={mapY(t)} />
            ))}
          </g>
        )}

        {/* Axes */}
        <g stroke="#0F172A" strokeWidth="1.4">
          <line x1={padL} y1={padT} x2={padL} y2={padT + plotH} />
          <line x1={padL} y1={padT + plotH} x2={padL + plotW} y2={padT + plotH} />
          {/* Axis arrowheads */}
          <polygon points={`${padL},${padT - 5} ${padL - 3.5},${padT + 2} ${padL + 3.5},${padT + 2}`} fill="#0F172A" />
          <polygon
            points={`${padL + plotW + 5},${padT + plotH} ${padL + plotW - 2},${padT + plotH - 3.5} ${padL + plotW - 2},${padT + plotH + 3.5}`}
            fill="#0F172A"
          />
        </g>

        {/* Tick labels */}
        <g fontSize="9.5" fill="#334155">
          {xTicks.map((t, i) => (
            <text key={`xt-${i}`} x={mapX(t)} y={padT + plotH + 14} textAnchor="middle">
              {fmt(t)}
            </text>
          ))}
          {yTicks.map((t, i) => (
            <text key={`yt-${i}`} x={padL - 7} y={mapY(t) + 3} textAnchor="end">
              {fmt(t)}
            </text>
          ))}
        </g>

        {/* Axis Titles */}
        <text x={padL + plotW / 2} y={H - 8} textAnchor="middle" fontSize="10.5" fontWeight="600" fill="#0F172A">
          {graph.xLabel}
        </text>
        <text
          x="14"
          y={padT + plotH / 2}
          textAnchor="middle"
          fontSize="10.5"
          fontWeight="600"
          fill="#0F172A"
          transform={`rotate(-90 14 ${padT + plotH / 2})`}
        >
          {graph.yLabel}
        </text>

        {/* Data Series */}
        {series.map((s, si) => {
          const color = s.color || palette[si % palette.length];
          const pts = (Array.isArray(s.points) ? s.points : []).filter(
            (p) => Number.isFinite(Number(p.x)) && Number.isFinite(Number(p.y)),
          );
          if (pts.length === 0) return null;

          if (isBar) {
            const barW = Math.max(10, Math.min(34, plotW / (pts.length * 1.8)));
            return (
              <g key={si}>
                {pts.map((p, pi) => {
                  const cx = mapX(Number(p.x));
                  const topY = mapY(Number(p.y));
                  return (
                    <rect
                      key={pi}
                      x={cx - barW / 2}
                      y={topY}
                      width={barW}
                      height={Math.max(1, padT + plotH - topY)}
                      fill={color}
                      opacity="0.86"
                      rx="2"
                    />
                  );
                })}
              </g>
            );
          }

          const d = pts
            .map((p, pi) => `${pi === 0 ? 'M' : 'L'} ${mapX(Number(p.x)).toFixed(1)} ${mapY(Number(p.y)).toFixed(1)}`)
            .join(' ');

          return (
            <g key={si}>
              {graph.kind !== 'scatter' && (
                <path d={d} fill="none" stroke={color} strokeWidth="2.1" strokeLinejoin="round" />
              )}
              {pts.map((p, pi) => (
                <circle
                  key={pi}
                  cx={mapX(Number(p.x))}
                  cy={mapY(Number(p.y))}
                  r="3.2"
                  fill="#FFFFFF"
                  stroke={color}
                  strokeWidth="1.8"
                />
              ))}
            </g>
          );
        })}

        {/* Legend if multiple series */}
        {series.length > 1 && allPts.length > 0 && (
          <g fontSize="9" fill="#0F172A">
            {series.slice(0, 3).map((s, si) => (
              <g key={si} transform={`translate(${padL + 8 + si * 110}, ${padT + 10})`}>
                <line x1="0" y1="0" x2="14" y2="0" stroke={s.color || palette[si % palette.length]} strokeWidth="2" />
                <text x="18" y="3">{s.label}</text>
              </g>
            ))}
          </g>
        )}
      </svg>
    </figure>
  );
}

// ==================== TEXTBOOK VECTOR DIAGRAM RENDERER ====================
function ExamDiagramSVG({ diagram }: { diagram: ExamDiagram }) {
  const labels = Array.isArray(diagram.labels) ? diagram.labels : [];
  const L = (i: number, fallback: string) => labels[i] || fallback;

  let body: React.ReactNode = null;

  switch (diagram.kind) {
    case 'triangle':
      body = (
        <g>
          <polygon points="65,155 245,155 65,45" fill="#F8FAFC" stroke="#0F172A" strokeWidth="2" />
          <rect x="65" y="139" width="16" height="16" fill="none" stroke="#0F172A" strokeWidth="1.3" />
          <text x="50" y="42" fontSize="11" fontWeight="700">{L(0, 'A')}</text>
          <text x="48" y="164" fontSize="11" fontWeight="700">{L(1, 'B')}</text>
          <text x="252" y="162" fontSize="11" fontWeight="700">{L(2, 'C')}</text>
          <text x="32" y="104" fontSize="10" fill="#1E3A8A" fontWeight="600">{L(3, 'h')}</text>
          <text x="150" y="172" textAnchor="middle" fontSize="10" fill="#1E3A8A" fontWeight="600">{L(4, 'b')}</text>
          <text x="172" y="92" fontSize="10" fill="#1E3A8A" fontWeight="600">{L(5, 'c')}</text>
        </g>
      );
      break;

    case 'circle':
      body = (
        <g>
          <circle cx="160" cy="100" r="64" fill="#F8FAFC" stroke="#0F172A" strokeWidth="2" />
          <circle cx="160" cy="100" r="2.8" fill="#0F172A" />
          <line x1="160" y1="100" x2="224" y2="100" stroke="#1E3A8A" strokeWidth="1.8" />
          <line x1="106" y1="68" x2="214" y2="68" stroke="#334155" strokeWidth="1.5" strokeDasharray="4 3" />
          <text x="154" y="114" fontSize="10.5" fontWeight="700">{L(0, 'O')}</text>
          <text x="190" y="94" fontSize="10" fill="#1E3A8A" fontWeight="600">{L(1, 'r')}</text>
          <text x="160" y="61" textAnchor="middle" fontSize="10" fill="#334155">{L(2, 'Chord AB')}</text>
        </g>
      );
      break;

    case 'rectangle':
      body = (
        <g>
          <rect x="65" y="55" width="190" height="90" fill="#F8FAFC" stroke="#0F172A" strokeWidth="2" />
          <text x="160" y="45" textAnchor="middle" fontSize="10.5" fontWeight="600" fill="#1E3A8A">{L(0, 'Length')}</text>
          <text x="266" y="104" fontSize="10.5" fontWeight="600" fill="#1E3A8A">{L(1, 'Width')}</text>
          <line x1="65" y1="145" x2="255" y2="55" stroke="#64748B" strokeWidth="1" strokeDasharray="4 3" />
          <text x="160" y="164" textAnchor="middle" fontSize="9.5" fill="#475569">{L(2, 'Not drawn to scale')}</text>
        </g>
      );
      break;

    case 'circuit':
      body = (
        <g stroke="#0F172A" strokeWidth="1.8" fill="none">
          <rect x="55" y="45" width="210" height="105" />
          {/* Battery */}
          <rect x="135" y="34" width="38" height="22" fill="#FFFFFF" stroke="none" />
          <line x1="146" y1="33" x2="146" y2="57" strokeWidth="2.4" />
          <line x1="158" y1="39" x2="158" y2="51" strokeWidth="3.2" />
          {/* Resistor */}
          <rect x="125" y="140" width="60" height="20" fill="#FFFFFF" />
          {/* Ammeter */}
          <circle cx="55" cy="97" r="14" fill="#FFFFFF" />
          <text x="55" y="101" textAnchor="middle" fontSize="11" fontWeight="700" stroke="none" fill="#1E3A8A">A</text>
          {/* Switch */}
          <circle cx="265" cy="85" r="3" fill="#0F172A" />
          <circle cx="265" cy="110" r="3" fill="#0F172A" />
          <line x1="265" y1="85" x2="278" y2="108" stroke="#1E3A8A" />
          <g stroke="none" fill="#0F172A" fontSize="10" fontWeight="600">
            <text x="155" y="25" textAnchor="middle">{L(0, 'Battery / Cell')}</text>
            <text x="155" y="176" textAnchor="middle">{L(1, 'Resistor R')}</text>
            <text x="28" y="99" textAnchor="end">{L(2, 'I')}</text>
            <text x="284" y="100">{L(3, 'Switch')}</text>
          </g>
        </g>
      );
      break;

    case 'beaker_setup':
      body = (
        <g>
          {/* Stand */}
          <line x1="85" y1="168" x2="235" y2="168" stroke="#0F172A" strokeWidth="2.5" />
          <line x1="115" y1="168" x2="115" y2="128" stroke="#334155" strokeWidth="2" />
          <line x1="205" y1="168" x2="205" y2="128" stroke="#334155" strokeWidth="2" />
          <line x1="108" y1="128" x2="212" y2="128" stroke="#0F172A" strokeWidth="3" />
          {/* Beaker */}
          <path d="M128 65 L128 126 Q128 128 134 128 L186 128 Q192 128 192 126 L192 65" fill="none" stroke="#0F172A" strokeWidth="2" />
          <rect x="130" y="94" width="60" height="32" fill="#BAE6FD" opacity="0.7" />
          {/* Thermometer */}
          <rect x="170" y="34" width="5" height="72" rx="2" fill="#FFFFFF" stroke="#0F172A" strokeWidth="1.2" />
          <circle cx="172.5" cy="108" r="4.5" fill="#DC2626" />
          {/* Flame */}
          <path d="M153 166 Q160 136 167 166 Z" fill="#F59E0B" opacity="0.9" />
          <g fontSize="9.5" fontWeight="600" fill="#0F172A">
            <text x="200" y="54">{L(0, 'Thermometer')}</text>
            <text x="64" y="102" textAnchor="end">{L(1, 'Liquid')}</text>
            <text x="205" y="120">{L(2, 'Beaker')}</text>
            <text x="160" y="182" textAnchor="middle">{L(3, 'Heat source')}</text>
          </g>
        </g>
      );
      break;

    case 'wave':
      body = (
        <g>
          <line x1="30" y1="100" x2="295" y2="100" stroke="#64748B" strokeWidth="1.3" strokeDasharray="4 3" />
          <path
            d="M35 100 Q 67 35, 100 100 T 165 100 T 230 100 T 295 100"
            fill="none"
            stroke="#1E3A8A"
            strokeWidth="2.4"
          />
          <line x1="67" y1="67" x2="67" y2="100" stroke="#DC2626" strokeWidth="1.4" />
          <line x1="67" y1="45" x2="197" y2="45" stroke="#0F172A" strokeWidth="1.2" />
          <g fontSize="9.5" fontWeight="600" fill="#0F172A">
            <text x="132" y="38" textAnchor="middle">{L(0, 'Wavelength (λ)')}</text>
            <text x="72" y="88" fill="#DC2626">{L(1, 'A')}</text>
            <text x="132" y="148" textAnchor="middle">{L(2, 'Trough')}</text>
            <text x="295" y="114" textAnchor="end">{L(3, 'Distance')}</text>
          </g>
        </g>
      );
      break;

    case 'ray_diagram':
      body = (
        <g>
          <line x1="25" y1="100" x2="295" y2="100" stroke="#334155" strokeWidth="1.2" />
          <ellipse cx="160" cy="100" rx="8" ry="58" fill="#E0F2FE" stroke="#1E3A8A" strokeWidth="1.6" />
          <line x1="85" y1="100" x2="85" y2="62" stroke="#0F172A" strokeWidth="2.2" />
          <line x1="85" y1="62" x2="160" y2="62" stroke="#DC2626" strokeWidth="1.3" />
          <line x1="160" y1="62" x2="265" y2="128" stroke="#DC2626" strokeWidth="1.3" />
          <line x1="85" y1="62" x2="265" y2="132" stroke="#1E3A8A" strokeWidth="1.2" strokeDasharray="3 2" />
          <circle cx="118" cy="100" r="2.5" fill="#0F172A" />
          <circle cx="202" cy="100" r="2.5" fill="#0F172A" />
          <g fontSize="9.5" fontWeight="600" fill="#0F172A">
            <text x="118" y="115" textAnchor="middle">{L(0, 'F')}</text>
            <text x="202" y="115" textAnchor="middle">{L(1, 'F')}</text>
            <text x="85" y="54" textAnchor="middle">{L(2, 'Object')}</text>
            <text x="160" y="34" textAnchor="middle">{L(3, 'Convex lens')}</text>
          </g>
        </g>
      );
      break;

    case 'cell':
      body = (
        <g>
          <ellipse cx="160" cy="100" rx="95" ry="62" fill="#ECFDF5" stroke="#0F6B46" strokeWidth="2.5" />
          <circle cx="145" cy="96" r="22" fill="#D1FAE5" stroke="#0F172A" strokeWidth="1.5" />
          <ellipse cx="212" cy="84" rx="14" ry="7" fill="#FEF3C7" stroke="#B45309" strokeWidth="1.3" />
          <ellipse cx="110" cy="128" rx="12" ry="6" fill="#FEF3C7" stroke="#B45309" strokeWidth="1.3" />
          <circle cx="196" cy="122" r="14" fill="#E0F2FE" stroke="#1E3A8A" strokeWidth="1.2" />
          <g fontSize="9.5" fontWeight="600" fill="#0F172A">
            <text x="145" y="99" textAnchor="middle">{L(0, 'Nucleus')}</text>
            <text x="212" y="68" textAnchor="middle">{L(1, 'Mitochondrion')}</text>
            <text x="196" y="148" textAnchor="middle">{L(2, 'Vacuole')}</text>
            <text x="64" y="58" textAnchor="middle">{L(3, 'Membrane')}</text>
          </g>
        </g>
      );
      break;

    case 'number_line':
      body = (
        <g>
          <line x1="35" y1="100" x2="285" y2="100" stroke="#0F172A" strokeWidth="2" />
          {Array.from({ length: 9 }, (_, i) => {
            const x = 50 + i * 27.5;
            const val = i - 4;
            return (
              <g key={i}>
                <line x1={x} y1="92" x2={x} y2="108" stroke="#0F172A" strokeWidth="1.5" />
                <text x={x} y="124" textAnchor="middle" fontSize="10">{val}</text>
              </g>
            );
          })}
          <circle cx={50 + 2 * 27.5} cy="100" r="4.5" fill="#1E3A8A" />
          <circle cx={50 + 6 * 27.5} cy="100" r="4.5" fill="#DC2626" />
          <text x="160" y="72" textAnchor="middle" fontSize="10" fontWeight="600" fill="#1E3A8A">
            {L(0, 'Marked points on number line')}
          </text>
        </g>
      );
      break;

    default:
      body = (
        <g>
          <rect x="45" y="68" width="230" height="36" fill="#E7F4F6" stroke="#1E3A8A" strokeWidth="1.8" />
          <line x1="135" y1="68" x2="135" y2="104" stroke="#1E3A8A" strokeWidth="1.6" />
          <text x="90" y="90" textAnchor="middle" fontSize="10.5" fontWeight="600">{L(0, 'Part A')}</text>
          <text x="195" y="90" textAnchor="middle" fontSize="10.5" fontWeight="600">{L(1, 'Part B')}</text>
          <text x="160" y="130" textAnchor="middle" fontSize="10" fill="#334155">{L(2, 'Total = 100%')}</text>
        </g>
      );
  }

  return (
    <figure className="my-3 inline-block max-w-full rounded-xl border border-slate-300 bg-white p-2.5 print-avoid-break">
      <svg viewBox="0 0 320 190" className="h-auto w-full max-w-[340px]" role="img" aria-label={diagram.title}>
        <text x="160" y="18" textAnchor="middle" fontSize="11" fontWeight="700" fill="#111827">
          {diagram.title}
        </text>
        {body}
      </svg>
      {diagram.caption && (
        <figcaption className="mt-1 text-center text-[10.5px] italic text-slate-600">
          {diagram.caption}
        </figcaption>
      )}
    </figure>
  );
}

export function ExamSetterModule({ school, session }: ExamSetterModuleProps) {
  const { toast } = useUI();
  const paperRef = useRef<HTMLDivElement | null>(null);
  const allowedClasses = useMemo(() => getAccessibleClasses(school, session), [school, session]);
  const [aiStatus, setAiStatus] = useState<{ geminiConfigured: boolean; geminiModel: string } | null>(null);
  const [serverAvailable, setServerAvailable] = useState<boolean | null>(null);

  const [subject, setSubject] = useState(session.staffSubject || 'Mathematics');
  const [className, setClassName] = useState(session.staffClass || allowedClasses[0] || 'Grade 10');
  const [curriculum, setCurriculum] = useState<'CBC' | '844'>(
    school.classes[session.staffClass || allowedClasses[0] || '']?.system || 'CBC',
  );
  const [assessmentName, setAssessmentName] = useState('End of Term Examination');
  const [term, setTerm] = useState<string>(school.profile.term || TERMS[0]);
  const [duration, setDuration] = useState('2 Hours');
  const [totalMarks, setTotalMarks] = useState(50);
  const [coverPageStyle, setCoverPageStyle] = useState<'knec' | 'modern' | 'classic' | 'minimal'>('knec');
  const [format, setFormat] = useState<'structured' | 'mcq' | 'mixed'>('mixed');
  const [totalQuestionsCount, setTotalQuestionsCount] = useState(20);
  const [mcqRange, setMcqRange] = useState('1 - 10');
  const [structRange, setStructRange] = useState('11 - 20');
  const [topics, setTopics] = useState('');
  const [description, setDescription] = useState('');
  const [includeDiagrams, setIncludeDiagrams] = useState(true);
  const [includeTables, setIncludeTables] = useState(true);
  const [includeGraphs, setIncludeGraphs] = useState(true);

  const [generating, setGenerating] = useState(false);
  const [savedExams, setSavedExams] = useState<GeneratedExam[]>(() => loadSavedExams(school.code));
  const [activeExam, setActiveExam] = useState<GeneratedExam | null>(() => loadSavedExams(school.code)[0] || null);
  const [viewMode, setViewMode] = useState<'paper' | 'scheme'>('paper');

  const paymentStorageKey = `kirwa_exam_payment_${school.code}_${(session.email || 'staff').toLowerCase()}`;
  const [mpesaPhone, setMpesaPhone] = useState<string>(() => {
    const matched = school.staff.find(
      (s) => s.email?.toLowerCase() === session.email?.toLowerCase(),
    );
    return matched?.phone || '';
  });
  const [examFee, setExamFee] = useState<number>(2);
  const [paymentState, setPaymentState] = useState<{
    checkoutRequestId: string;
    status: 'pending' | 'paid' | 'failed';
    receipt?: string;
    message?: string;
    checkoutUrl?: string;
    provider?: 'paystack' | 'daraja';
  } | null>(() => {
    try {
      const raw = localStorage.getItem(paymentStorageKey);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });
  const [paystackInfo, setPaystackInfo] = useState<{
    configured: boolean;
    mode: 'live' | 'test' | 'unconfigured';
  } | null>(null);
  const [paying, setPaying] = useState(false);
  const [checkingPayment, setCheckingPayment] = useState(false);

  const persistPayment = (next: typeof paymentState) => {
    setPaymentState(next);
    try {
      if (next && (next.status === 'pending' || next.status === 'paid')) {
        localStorage.setItem(paymentStorageKey, JSON.stringify(next));
      } else {
        localStorage.removeItem(paymentStorageKey);
      }
    } catch {
      // ignore storage errors
    }
  };

  useEffect(() => {
    let active = true;
    fetch('/api/kirwa-ai/status')
      .then(async (r) => {
        const ct = r.headers.get('content-type') || '';
        if (!r.ok || !ct.includes('application/json')) return null;
        return r.json();
      })
      .then((d) => {
        if (!active) return;
        if (d && typeof d.geminiConfigured === 'boolean') {
          setAiStatus({
            geminiConfigured: Boolean(d.geminiConfigured),
            geminiModel: d.geminiModel || 'gemini-3.5-flash-lite',
          });
          setServerAvailable(true);
        } else {
          setServerAvailable(false);
        }
      })
      .catch(() => {
        if (active) setServerAvailable(false);
      });
    fetch('/api/paystack/status')
      .then(async (r) => {
        const ct = r.headers.get('content-type') || '';
        if (!r.ok || !ct.includes('application/json')) return null;
        return r.json();
      })
      .then((d) => active && d && setPaystackInfo(d))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const checkPaymentStatus = async (checkoutId: string, silent = false) => {
    if (!checkoutId) return;
    if (!silent) setCheckingPayment(true);
    try {
      const res = await fetch(`/api/exam-setter/payment/${encodeURIComponent(checkoutId)}`);
      const data = (await res.json()) as {
        status?: 'pending' | 'paid' | 'generating' | 'consumed' | 'failed';
        receipt?: string;
        resultDesc?: string;
        amount?: number;
        error?: string;
      };
      if (res.status === 404 || data.status === 'consumed') {
        persistPayment(null);
        return;
      }
      if (data.status === 'paid') {
        const paidAmount = data.amount || examFee;
        persistPayment({
          checkoutRequestId: checkoutId,
          status: 'paid',
          receipt: data.receipt,
          provider: 'paystack',
          message: data.resultDesc || `KSh ${paidAmount.toLocaleString('en-KE')} payment confirmed! You can now generate your exam paper.`,
        });
        if (!silent) toast(`KSh ${paidAmount.toLocaleString('en-KE')} payment confirmed! Ready to generate exam.`, 'success');
      } else if (data.status === 'failed') {
        persistPayment({
          checkoutRequestId: checkoutId,
          status: 'failed',
          provider: 'paystack',
          message: data.resultDesc || 'Payment was cancelled or failed. Please try again.',
        });
        if (!silent) toast(data.resultDesc || 'Payment not completed.', 'error');
      } else if (data.status === 'pending' && data.resultDesc) {
        setPaymentState((prev) =>
          prev && prev.checkoutRequestId === checkoutId
            ? { ...prev, message: data.resultDesc }
            : prev,
        );
      }
    } catch {
      if (!silent) toast('Could not verify payment status right now.', 'error');
    } finally {
      if (!silent) setCheckingPayment(false);
    }
  };

  // Poll pending payment every 1 second so confirmation unlocks immediately after PIN entry
  useEffect(() => {
    if (paymentState?.status !== 'pending' || !paymentState.checkoutRequestId) return;
    const id = paymentState.checkoutRequestId;
    const timer = window.setInterval(() => {
      void checkPaymentStatus(id, true);
    }, 1000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paymentState?.status, paymentState?.checkoutRequestId]);

  const handlePayExamFee = async (method: 'mpesa' | 'checkout' = 'mpesa') => {
    if (method === 'mpesa' && !/^(\+?254|0)?[17]\d{8}$/.test(mpesaPhone.trim().replace(/\s+/g, ''))) {
      toast('Enter a valid Kenyan M-Pesa phone number (e.g. 0712345678).', 'error');
      return;
    }
    setPaying(true);
    try {
      const res = await fetch('/api/exam-setter/pay-paystack', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userRole: session.role,
          method,
          amount: examFee,
          phone: mpesaPhone.trim(),
          schoolCode: school.code,
          userEmail: session.email,
        }),
      });
      const data = (await res.json()) as {
        checkoutRequestId?: string;
        reference?: string;
        authorizationUrl?: string;
        customerMessage?: string;
        amount?: number;
        status?: 'pending' | 'paid' | 'failed';
        error?: string;
      };
      const refId = data.reference || data.checkoutRequestId;
      if (!res.ok || !refId) {
        throw new Error(data.error || 'Could not start Paystack payment.');
      }
      const safeCheckoutUrl =
        typeof data.authorizationUrl === 'string' && /^https:\/\//i.test(data.authorizationUrl)
          ? data.authorizationUrl
          : undefined;

      const currentAmount = data.amount || examFee;
      persistPayment({
        checkoutRequestId: refId,
        status: data.status === 'paid' ? 'paid' : 'pending',
        receipt: data.status === 'paid' ? refId : undefined,
        checkoutUrl: safeCheckoutUrl,
        provider: 'paystack',
        message:
          data.customerMessage ||
          (method === 'checkout'
            ? `Open the Paystack checkout link to complete your KSh ${currentAmount.toLocaleString('en-KE')} payment.`
            : `Check your phone and enter your M-Pesa PIN to pay KSh ${currentAmount.toLocaleString('en-KE')}.`),
      });
      toast(
        data.status === 'paid'
          ? `KSh ${currentAmount.toLocaleString('en-KE')} payment confirmed! Ready to generate exam.`
          : method === 'checkout'
            ? 'Paystack checkout link ready!'
            : 'M-Pesa prompt sent via Paystack!',
        'success',
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Paystack payment failed to start.', 'error');
    } finally {
      setPaying(false);
    }
  };

  if (!TEACHER_ROLES.has(session.role)) {
    return (
      <Panel title="Teacher Access Only">
        <p className="text-sm text-slate-600">
          The Kirwa AI Exam Setter is restricted to teachers and academic leadership accounts.
        </p>
      </Panel>
    );
  }

  const useLocalBuilder = serverAvailable === false || (aiStatus !== null && !aiStatus.geminiConfigured);

  const generateWithLocalBuilder = () => {
    const localPaper = generateLocalExamPaper({
      subject,
      className,
      curriculum,
      assessmentName,
      term,
      duration,
      topics,
      totalMarks,
      format,
      totalQuestionsCount,
      mcqRange,
      structRange,
      description,
      includeDiagrams,
      includeTables,
      includeGraphs,
    });
    const generated: GeneratedExam = {
      id: `exlocal_${Date.now().toString(36)}`,
      createdAt: new Date().toISOString(),
      ...localPaper,
      engineUsed: 'local',
    };
    const nextList = [generated, ...savedExams].slice(0, 20);
    setSavedExams(nextList);
    saveExams(school.code, nextList);
    setActiveExam(generated);
    setViewMode('paper');
    toast('Exam generated using built-in Kirwa Exam Builder.', 'success');
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!topics.trim() || !assessmentName.trim() || !subject.trim()) {
      toast('Enter subject, assessment name, and areas to be tested.', 'error');
      return;
    }

    if (useLocalBuilder) {
      setGenerating(true);
      try {
        generateWithLocalBuilder();
      } finally {
        setGenerating(false);
      }
      return;
    }

    if (!paymentState || paymentState.status !== 'paid') {
      toast(`Please pay KSh ${examFee.toLocaleString('en-KE')} via Paystack first to unlock exam generation.`, 'error');
      return;
    }
    setGenerating(true);
    try {
      const res = await fetch('/api/kirwa-ai/generate-exam', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userRole: session.role,
          paymentReference: paymentState.checkoutRequestId,
          subject,
          className,
          curriculum,
          assessmentName,
          term,
          duration,
          topics,
          totalMarks,
          format,
          totalQuestionsCount,
          mcqRange,
          structRange,
          description,
          includeDiagrams,
          includeTables,
          includeGraphs,
        }),
      });
      const ct = res.headers.get('content-type') || '';
      if (res.status === 404 || res.status === 405 || res.status === 501 || ct.includes('text/html')) {
        setServerAvailable(false);
        generateWithLocalBuilder();
        return;
      }
      const payload = (await res.json()) as {
        exam?: Partial<GeneratedExam>;
        engineUsed?: 'gemini';
        modelUsed?: string;
        error?: string;
      };
      if (res.status === 402) {
        persistPayment(null);
        throw new Error(payload.error || `Pay KSh ${examFee.toLocaleString('en-KE')} via Paystack first to generate this exam paper.`);
      }
      if (!res.ok || !payload.exam) {
        generateWithLocalBuilder();
        return;
      }

      const generated: GeneratedExam = {
        id: `exai_${Date.now().toString(36)}`,
        createdAt: new Date().toISOString(),
        title: payload.exam.title || assessmentName,
        subject: payload.exam.subject || subject,
        className: payload.exam.className || className,
        curriculum: payload.exam.curriculum === '844' ? '844' : 'CBC',
        term: payload.exam.term || term,
        duration: payload.exam.duration || duration,
        totalMarks: Number(payload.exam.totalMarks) || totalMarks,
        instructions: Array.isArray(payload.exam.instructions)
          ? payload.exam.instructions
          : ['Answer ALL questions in the spaces provided.', 'Show all your working clearly.'],
        sections: Array.isArray(payload.exam.sections) ? payload.exam.sections : [],
        engineUsed: 'gemini',
        modelUsed: payload.modelUsed || 'gemini-3.5-flash-lite',
      };

      const nextList = [generated, ...savedExams].slice(0, 20);
      setSavedExams(nextList);
      saveExams(school.code, nextList);
      setActiveExam(generated);
      setViewMode('paper');
      persistPayment(null);
      toast(`Exam generated! (KSh ${examFee.toLocaleString('en-KE')} Paystack credit used)`, 'success');
    } catch {
      setServerAvailable(false);
      generateWithLocalBuilder();
    } finally {
      setGenerating(false);
    }
  };

  const handleDownloadHtml = () => {
    const node = paperRef.current;
    if (!node || !activeExam) return;
    const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${activeExam.title} - ${activeExam.subject}</title>
<style>
  @page { size: A4; margin: 20mm; }
  body { font-family: Arial, Helvetica, sans-serif; color: #0f172a; margin: 0 auto; max-width: 800px; line-height: 1.5; background: #ffffff; }
  .page-container { background: #fff; padding: 20px; }
  table { border-collapse: collapse; width: 100%; margin: 12px 0; }
  th, td { border: 1px solid #334155; padding: 6px 8px; font-size: 12px; text-align: left; }
  th { background: #f1f5f9; }
  figure { margin: 12px 0; padding: 8px; border: 1px solid #cbd5e1; border-radius: 8px; display: inline-block; background: #fff; }
  .answer-line { border-bottom: 1px dotted #64748b; height: 26px; margin: 4px 0; }
  .math-expr { font-family: 'Times New Roman', Times, serif; font-style: italic; font-weight: bold; }
  .fraction { display: inline-flex; flex-direction: column; vertical-align: middle; text-align: center; margin: 0 3px; font-size: 0.95em; }
  .fraction > span:first-child { border-bottom: 1px solid #0f172a; padding-bottom: 1px; }
  .fraction > span:last-child { padding-top: 1px; }
  @media print {
    body { margin: 0; max-width: none; }
    .page-break { page-break-after: always; break-after: page; }
  }
</style>
</head>
<body>
<div class="page-container">
${node.innerHTML}
</div>
</body>
</html>`;
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const safeName = `${activeExam.subject}_${activeExam.className}_${viewMode}`.replace(/[^a-z0-9_-]+/gi, '_');
    a.download = `${safeName}.html`;
    a.click();
    URL.revokeObjectURL(url);
    toast('Downloaded exam paper! Open it in any browser and press Ctrl+P / Cmd+P to save as PDF.', 'success');
  };

  return (
    <div className="space-y-6">
      <div className="no-print">
        <PageHeader
          title="Kirwa AI Exam Setter"
          description={`Teacher-only exam generator for ${school.profile.name}. Creates printable PDF exams with vector drawings, tables, Math/Physics/Chemistry graphs, and a marking scheme.`}
        />
      </div>

      {/* Exam Blueprint Form */}
      <div className="no-print grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <Panel
            title="Set Exam Blueprint"
            subtitle={
              serverAvailable && aiStatus?.geminiConfigured
                ? `Powered by Gemini (${aiStatus.geminiModel || 'gemini-3.5-flash-lite'})`
                : 'Built-in Exam Builder — works offline & on GitHub Pages with printable PDF & marking scheme'
            }
          >
            <form onSubmit={(e) => void handleGenerate(e)} className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Field label="Subject">
                  <select className={selectCls} value={subject} onChange={(e) => setSubject(e.target.value)}>
                    {COMMON_SUBJECTS.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Class / Level">
                  <input
                    className={inputCls}
                    value={className}
                    onChange={(e) => setClassName(e.target.value)}
                    placeholder="e.g. Grade 10 or Form 3"
                  />
                </Field>
                <Field label="Curriculum">
                  <select
                    className={selectCls}
                    value={curriculum}
                    onChange={(e) => setCurriculum(e.target.value as 'CBC' | '844')}
                  >
                    <option value="CBC">CBC / CBE</option>
                    <option value="844">8-4-4 (KCSE)</option>
                  </select>
                </Field>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <div className="sm:col-span-2">
                  <Field label="Assessment Name">
                    <input
                      className={inputCls}
                      value={assessmentName}
                      onChange={(e) => setAssessmentName(e.target.value)}
                      placeholder="e.g. End of Term 2 Examination"
                      required
                    />
                  </Field>
                </div>
                <Field label="Term">
                  <select className={selectCls} value={term} onChange={(e) => setTerm(e.target.value)}>
                    {TERMS.map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Total Marks">
                  <input
                    type="number"
                    min={10}
                    max={200}
                    className={inputCls}
                    value={totalMarks}
                    onChange={(e) => setTotalMarks(Number(e.target.value) || 50)}
                    required
                  />
                </Field>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="Cover Page Style">
                  <select
                    className={selectCls}
                    value={coverPageStyle}
                    onChange={(e) => setCoverPageStyle(e.target.value as 'knec' | 'modern' | 'classic' | 'minimal')}
                  >
                    <option value="knec">KNEC / National Exam Style (With Examiner Score Table)</option>
                    <option value="modern">Modern Cheborge High Style (Clean Badge & Instructions Box)</option>
                    <option value="classic">Classic Academic Style (Formal Center Header)</option>
                    <option value="minimal">Minimalist Layout (Compact Student & School Info)</option>
                  </select>
                </Field>
                <Field label="Time Allowed">
                  <input
                    className={inputCls}
                    value={duration}
                    onChange={(e) => setDuration(e.target.value)}
                    placeholder="e.g. 2 ½ hours"
                  />
                </Field>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="Question Format">
                  <select
                    className={selectCls}
                    value={format}
                    onChange={(e) => setFormat(e.target.value as 'structured' | 'mcq' | 'mixed')}
                  >
                    <option value="structured">Structured Questions Only</option>
                    <option value="mcq">Multiple Choice (MCQ) Only</option>
                    <option value="mixed">Multiple Choice + Structured</option>
                  </select>
                </Field>
                <Field label="Total Questions Needed (Exact)">
                  <input
                    type="number"
                    min={5}
                    max={60}
                    className={inputCls}
                    value={totalQuestionsCount}
                    onChange={(e) => setTotalQuestionsCount(Number(e.target.value) || 20)}
                    required
                  />
                </Field>
              </div>

              {format === 'mixed' && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <Field label="Section A (MCQ) Range">
                    <input
                      className={inputCls}
                      value={mcqRange}
                      onChange={(e) => setMcqRange(e.target.value)}
                      placeholder="e.g. 1 - 20"
                    />
                  </Field>
                  <Field label="Section B (Structured) Range">
                    <input
                      className={inputCls}
                      value={structRange}
                      onChange={(e) => setStructRange(e.target.value)}
                      placeholder="e.g. 21 - 40"
                    />
                  </Field>
                </div>
              )}

              <Field label="Areas / Topics to be Tested">
                <textarea
                  rows={2}
                  className={inputCls}
                  value={topics}
                  onChange={(e) => setTopics(e.target.value)}
                  placeholder="e.g. Quadratic equations, trigonometry, plotting graphs, probability tables, linear motion"
                  required
                />
              </Field>

              <Field label="Describe the Questions (Optional)">
                <textarea
                  rows={2}
                  className={inputCls}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="e.g. Include one velocity-time graph question, one circuit diagram question, and a titration or frequency table."
                />
              </Field>

              <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-slate-700">
                <label className="inline-flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={includeDiagrams}
                    onChange={(e) => setIncludeDiagrams(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-[#1E3A8A]"
                  />
                  Include Drawings / Diagrams
                </label>
                <label className="inline-flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={includeTables}
                    onChange={(e) => setIncludeTables(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-[#1E3A8A]"
                  />
                  Include Data Tables
                </label>
                <label className="inline-flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={includeGraphs}
                    onChange={(e) => setIncludeGraphs(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-[#1E3A8A]"
                  />
                  Include Math/Physics/Chemistry Graphs
                </label>
              </div>

              {useLocalBuilder ? (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5">
                  <p className="text-xs font-semibold text-emerald-900">
                    Built-in Exam Builder Ready (No Server Required)
                  </p>
                  <p className="mt-0.5 text-[11px] text-emerald-800">
                    Generates structured CBC/CBE &amp; 8-4-4 exam papers with diagrams, tables, graphs, and a full marking scheme directly in your browser.
                  </p>
                </div>
              ) : (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-[#111827]">
                        Exam Setter Fee: <span className="text-emerald-700">KSh {examFee.toLocaleString('en-KE')}</span> per paper (Max: KSh 100,000)
                      </p>
                      <p className="text-[11px] text-slate-600">
                        {paystackInfo?.configured
                          ? paystackInfo.mode === 'live'
                            ? 'Paystack Live Mode ready — your M-Pesa prompt will pop up on your phone immediately.'
                            : 'Paystack Test Mode: use test phone 0710000000, or switch to your Live Key (sk_live_...) in Settings > Secrets for real phone prompts.'
                          : 'Add PAYSTACK_SECRET_KEY in Settings > Secrets to activate payments.'}
                      </p>
                    </div>
                    {paymentState?.status === 'paid' && (
                      <span className="rounded-md bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                        Paid · Ready
                      </span>
                    )}
                  </div>

                  {paymentState?.status !== 'paid' && (
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12 sm:items-end">
                      <div className="sm:col-span-4">
                        <Field label="M-Pesa Phone Number">
                          <input
                            className={`${inputCls} font-mono`}
                            value={mpesaPhone}
                            onChange={(e) => setMpesaPhone(e.target.value)}
                            placeholder="0712345678"
                          />
                        </Field>
                      </div>
                      <div className="sm:col-span-3">
                        <Field label="Fee (KSh, Max 100,000)">
                          <input
                            type="number"
                            min={1}
                            max={100000}
                            className={`${inputCls} font-mono`}
                            value={examFee}
                            onChange={(e) => setExamFee(Math.max(1, Math.min(100000, Number(e.target.value) || 1)))}
                          />
                        </Field>
                      </div>
                      <div className="sm:col-span-5 flex flex-wrap gap-2">
                        <Button
                          type="button"
                          variant="success"
                          disabled={paying}
                          onClick={() => void handlePayExamFee('mpesa')}
                        >
                          {paying ? 'Sending…' : `Pay KSh ${examFee.toLocaleString('en-KE')} (M-Pesa)`}
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={paying}
                          onClick={() => void handlePayExamFee('checkout')}
                        >
                          Pay KSh {examFee.toLocaleString('en-KE')} (Link)
                        </Button>
                      </div>
                    </div>
                  )}

                  {paymentState?.checkoutUrl && paymentState.status !== 'paid' && (
                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={paymentState.checkoutUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center rounded-xl border border-emerald-600 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-50"
                      >
                        Open Paystack Payment Page
                      </a>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={checkingPayment}
                        onClick={() => void checkPaymentStatus(paymentState.checkoutRequestId)}
                      >
                        {checkingPayment ? 'Checking…' : 'Verify Payment'}
                      </Button>
                    </div>
                  )}

                  {paymentState?.status === 'pending' && !paymentState.checkoutUrl && (
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={checkingPayment}
                        onClick={() => void checkPaymentStatus(paymentState.checkoutRequestId)}
                      >
                        {checkingPayment ? 'Checking…' : 'Check Payment Status'}
                      </Button>
                    </div>
                  )}

                  {paymentState?.message && (
                    <p
                      className={`rounded-lg border px-2.5 py-1.5 text-[11px] ${
                        paymentState.status === 'paid'
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                          : paymentState.status === 'failed'
                            ? 'border-rose-200 bg-rose-50 text-rose-700'
                            : 'border-slate-200 bg-white text-slate-700'
                      }`}
                    >
                      {paymentState.message}
                    </p>
                  )}
                </div>
              )}

              <div className="pt-1">
                <Button
                  type="submit"
                  disabled={generating || (!useLocalBuilder && paymentState?.status !== 'paid')}
                  className="w-full sm:w-auto"
                >
                  <Sparkles className="h-4 w-4" />
                  {generating
                    ? 'Generating exam paper…'
                    : useLocalBuilder || paymentState?.status === 'paid'
                      ? 'Generate Printable Exam Paper'
                      : `Pay KSh ${examFee.toLocaleString('en-KE')} to Generate Exam`}
                </Button>
              </div>
            </form>
          </Panel>
        </div>

        {/* Saved Exams History */}
        <div className="lg:col-span-4">
          <Panel title="Saved Generated Exams" subtitle={`${savedExams.length} paper(s)`}>
            {savedExams.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">
                Generated exams will appear here so you can reopen, print PDF, or download anytime.
              </p>
            ) : (
              <div className="space-y-2 max-h-[420px] overflow-y-auto">
                {savedExams.map((ex) => {
                  const active = activeExam?.id === ex.id;
                  return (
                    <div
                      key={ex.id}
                      className={`flex items-start justify-between gap-2 rounded-xl border p-3 transition-colors ${
                        active
                          ? 'border-[#1E3A8A] bg-[#F0F8FA]'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setActiveExam(ex);
                          setViewMode('paper');
                        }}
                        className="min-w-0 flex-1 text-left"
                      >
                        <p className="truncate text-xs font-semibold text-[#111827]">{ex.title}</p>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          {ex.subject} · {ex.className} · {ex.totalMarks} mks
                        </p>
                        <p className="mt-0.5 text-[10px] text-slate-400">
                          {ex.term} ·{' '}
                          {ex.engineUsed === 'local'
                            ? 'Built-in Exam Builder'
                            : `Gemini (${ex.modelUsed || 'gemini-3.5-flash-lite'})`}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const next = savedExams.filter((x) => x.id !== ex.id);
                          setSavedExams(next);
                          saveExams(school.code, next);
                          if (activeExam?.id === ex.id) setActiveExam(next[0] || null);
                        }}
                        className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        aria-label="Delete saved exam"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </Panel>
        </div>
      </div>

      {/* Rendered Examination Paper / Marking Scheme */}
      {activeExam && (
        <div className="space-y-3">
          <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-xs">
            <div className="flex items-center gap-1.5 rounded-xl bg-slate-100 p-1 text-xs font-medium">
              <button
                type="button"
                onClick={() => setViewMode('paper')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition-colors ${
                  viewMode === 'paper' ? 'bg-white text-[#111827] shadow-xs' : 'text-slate-600'
                }`}
              >
                <FileText className="h-3.5 w-3.5" />
                Exam Paper
              </button>
              <button
                type="button"
                onClick={() => setViewMode('scheme')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition-colors ${
                  viewMode === 'scheme' ? 'bg-white text-[#111827] shadow-xs' : 'text-slate-600'
                }`}
              >
                <CheckSquare className="h-3.5 w-3.5" />
                Marking Scheme
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button variant="secondary" onClick={handleDownloadHtml}>
                <Download className="h-4 w-4" />
                Download Exam File
              </Button>
              <Button onClick={() => window.print()}>
                <Printer className="h-4 w-4" />
                Print / Save as PDF
              </Button>
            </div>
          </div>

          <div
            ref={paperRef}
            className="print-sheet mx-auto max-w-[840px] rounded-2xl border border-slate-200 bg-white p-7 text-[#0F172A] shadow-sm sm:p-10"
          >
            {/* Official Kenyan Exam Header */}
            <div className="border-b-2 border-[#111827] pb-4 text-center">
              <p className="font-display text-xl font-bold uppercase tracking-wide text-[#111827]">
                {school.profile.name}
              </p>
              {school.profile.motto && (
                <p className="text-xs italic text-slate-600">{school.profile.motto}</p>
              )}
              <p className="mt-2 font-display text-base font-bold uppercase text-[#1E3A8A]">
                {activeExam.title} — {activeExam.term}
                {viewMode === 'scheme' ? ' (MARKING SCHEME)' : ''}
              </p>
              <p className="mt-0.5 text-sm font-semibold">
                {activeExam.subject} · {activeExam.className} ({activeExam.curriculum === '844' ? '8-4-4' : 'CBC / CBE'})
              </p>
              <p className="mt-0.5 text-xs text-slate-600">
                Time Allowed: <strong>{activeExam.duration}</strong> &nbsp;|&nbsp; Total Marks:{' '}
                <strong>{activeExam.totalMarks}</strong>
              </p>
            </div>

            {/* Candidate Details Box (Exam Paper only) */}
            {viewMode === 'paper' && (
              <div className="my-4 grid grid-cols-2 gap-3 rounded-xl border border-slate-400 p-3 text-xs sm:grid-cols-4">
                <div><strong>Name:</strong> ___________________</div>
                <div><strong>Adm No:</strong> _______________</div>
                <div><strong>Class/Str:</strong> _____________</div>
                <div><strong>Date:</strong> _________________</div>
              </div>
            )}

            {/* Instructions */}
            {viewMode === 'paper' && activeExam.instructions.length > 0 && (
              <div className="mb-5 rounded-xl bg-slate-50 px-4 py-3 text-xs">
                <p className="font-bold uppercase text-[#111827]">Instructions to Candidates:</p>
                <ol className="mt-1 list-decimal space-y-0.5 pl-4 text-slate-700">
                  {activeExam.instructions.map((ins, i) => (
                    <li key={i}>{ins}</li>
                  ))}
                </ol>
              </div>
            )}

            {/* Sections & Questions */}
            <div className="space-y-6">
              {activeExam.sections.map((sec, si) => (
                <section key={si} className="space-y-4">
                  <div className="border-b border-slate-300 pb-1">
                    <h2 className="font-display text-sm font-bold uppercase tracking-wide text-[#111827]">
                      {sec.name}
                    </h2>
                    {sec.instructions && (
                      <p className="text-xs italic text-slate-600">{sec.instructions}</p>
                    )}
                  </div>

                  <div className="space-y-5">
                    {(sec.questions || []).map((q, qi) => (
                      <div key={qi} className="print-avoid-break space-y-2 text-[13px] leading-relaxed">
                        <div className="flex items-start justify-between gap-4">
                          <p className="flex-1">
                            <strong className="mr-1.5">{q.number || qi + 1}.</strong>
                            {q.prompt}
                          </p>
                          <span className="shrink-0 font-mono text-xs font-semibold text-slate-700">
                            ({q.marks} mk{q.marks === 1 ? '' : 's'})
                          </span>
                        </div>

                        {/* Data Table */}
                        {q.table && Array.isArray(q.table.headers) && q.table.headers.length > 0 && (
                          <div className="overflow-x-auto pl-4">
                            {q.table.caption && (
                              <p className="mb-1 text-xs font-semibold text-slate-700">{q.table.caption}</p>
                            )}
                            <table className="min-w-[320px] border-collapse text-xs">
                              <thead>
                                <tr className="bg-slate-100">
                                  {q.table.headers.map((h, hi) => (
                                    <th key={hi} className="border border-slate-500 px-2.5 py-1.5 text-left font-bold">
                                      {h}
                                    </th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody>
                                {(q.table.rows || []).map((row, ri) => (
                                  <tr key={ri}>
                                    {q.table!.headers.map((_, ci) => (
                                      <td key={ci} className="border border-slate-400 px-2.5 py-1.5">
                                        {row[ci] ?? ''}
                                      </td>
                                    ))}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}

                        {/* Vector Graph */}
                        {q.graph && <div className="pl-4"><ExamGraphSVG graph={q.graph} /></div>}

                        {/* Vector Diagram / Drawing */}
                        {q.diagram && <div className="pl-4"><ExamDiagramSVG diagram={q.diagram} /></div>}

                        {/* Student Paper Body */}
                        {viewMode === 'paper' ? (
                          <div className="pl-5">
                            {q.type === 'mcq' && Array.isArray(q.options) && (
                              <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                                {q.options.map((opt, oi) => (
                                  <p key={oi} className="text-[12.5px]">{opt}</p>
                                ))}
                              </div>
                            )}

                            {Array.isArray(q.subParts) && q.subParts.length > 0 ? (
                              <div className="space-y-3 pt-1">
                                {q.subParts.map((sp, spi) => (
                                  <div key={spi}>
                                    <div className="flex items-start justify-between gap-3">
                                      <p>
                                        <strong className="mr-1.5">{sp.label}</strong>
                                        {sp.text}
                                      </p>
                                      <span className="shrink-0 font-mono text-[11px] text-slate-600">
                                        ({sp.marks} mk{sp.marks === 1 ? '' : 's'})
                                      </span>
                                    </div>
                                    {/* No answer lines for Mathematics; plain spacing only */}
                                    {activeExam.subject.toLowerCase() !== 'mathematics' && (
                                      <div className="mt-1 space-y-1">
                                        {Array.from({ length: Math.min(8, Math.max(1, sp.lines || 2)) }).map((_, li) => (
                                          <div key={li} className="answer-line h-5 border-b border-dotted border-slate-400" />
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                ))}
                              </div>
                            ) : (
                              q.type === 'structured' &&
                              activeExam.subject.toLowerCase() !== 'mathematics' && (
                                <div className="mt-1.5 space-y-1">
                                  {Array.from({ length: Math.min(10, Math.max(2, q.lines || 3)) }).map((_, li) => (
                                    <div key={li} className="answer-line h-5 border-b border-dotted border-slate-400" />
                                  ))}
                                </div>
                              )
                            )}
                          </div>
                        ) : (
                          /* Marking Scheme Answer (Written downwards vertically) */
                          <div className="ml-4 rounded-lg border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-950">
                            <p className="font-bold text-emerald-800 mb-1">Solution / Marking Guide:</p>
                            <div className="whitespace-pre-line leading-relaxed text-slate-800">
                              {q.markingGuide || 'Refer to standard marking scheme.'}
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </section>
              ))}
            </div>

            <div className="mt-8 border-t border-slate-300 pt-3 text-center text-[10.5px] text-slate-500">
              Prepared by {session.name} ({ROLE_LABELS[session.role]}) · {school.profile.name} · Powered by Kirwa Analytics
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

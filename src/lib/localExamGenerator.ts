export interface LocalExamTable {
  caption?: string;
  headers: string[];
  rows: string[][];
}

export interface LocalExamGraph {
  kind: 'line' | 'parabola' | 'velocity_time' | 'titration' | 'bar' | 'scatter';
  title: string;
  xLabel: string;
  yLabel: string;
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  showGrid?: boolean;
  series: Array<{
    label: string;
    color?: string;
    points: Array<{ x: number; y: number }>;
  }>;
}

export interface LocalExamDiagram {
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

export interface LocalExamSubPart {
  label: string;
  text: string;
  marks: number;
  lines?: number;
}

export interface LocalExamQuestion {
  number: string;
  marks: number;
  type: 'mcq' | 'structured';
  prompt: string;
  options?: string[];
  subParts?: LocalExamSubPart[];
  lines?: number;
  table?: LocalExamTable;
  graph?: LocalExamGraph;
  diagram?: LocalExamDiagram;
  markingGuide: string;
}

export interface LocalExamSection {
  name: string;
  instructions?: string;
  questions: LocalExamQuestion[];
}

export interface LocalExamInput {
  subject: string;
  className: string;
  curriculum: 'CBC' | '844';
  assessmentName: string;
  term: string;
  duration: string;
  topics: string;
  totalMarks: number;
  format: 'structured' | 'mcq' | 'mixed';
  totalQuestionsCount: number;
  mcqRange?: string;
  structRange?: string;
  description?: string;
  includeDiagrams?: boolean;
  includeTables?: boolean;
  includeGraphs?: boolean;
}

export interface LocalExamPaper {
  title: string;
  subject: string;
  className: string;
  curriculum: 'CBC' | '844';
  term: string;
  duration: string;
  totalMarks: number;
  instructions: string[];
  sections: LocalExamSection[];
  modelUsed: string;
}

function parseTopics(raw: string, subject: string): string[] {
  const parts = String(raw || '')
    .split(/[\n,;]+|\s+\band\b\s+/i)
    .map((t) => t.replace(/^[-•*\d.)\s]+/, '').trim())
    .filter((t) => t.length >= 2);

  if (parts.length > 0) return parts;
  return [`Core Principles of ${subject}`, `Applied Problem Solving in ${subject}`, `Analysis & Evaluation`];
}

function parseRangeCount(rangeStr: string | undefined): number {
  if (!rangeStr) return 0;
  const m = String(rangeStr).match(/(\d+)\s*[-–to]+\s*(\d+)/i);
  if (!m) return 0;
  const start = Number(m[1]);
  const end = Number(m[2]);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return 0;
  return Math.min(60, end - start + 1);
}

function subjectFamily(subject: string): 'math' | 'physics' | 'chemistry' | 'biology' | 'language' | 'humanities' | 'business' | 'tech' | 'general' {
  const s = subject.toLowerCase();
  if (s.includes('math')) return 'math';
  if (s.includes('phys')) return 'physics';
  if (s.includes('chem')) return 'chemistry';
  if (s.includes('bio') || s.includes('integrated science') || s.includes('agri')) return 'biology';
  if (s.includes('english') || s.includes('kiswahili')) return 'language';
  if (s.includes('history') || s.includes('geo') || s.includes('cre') || s.includes('social')) return 'humanities';
  if (s.includes('business')) return 'business';
  if (s.includes('computer')) return 'tech';
  return 'general';
}

function distributeMarks(total: number, counts: number[]): number[] {
  const n = counts.length;
  if (n === 0) return [];
  const safeTotal = Math.max(n, Math.round(total));
  const weightsSum = counts.reduce((a, b) => a + b, 0) || n;
  const allocated = counts.map((w) => Math.max(1, Math.floor((safeTotal * w) / weightsSum)));
  let diff = safeTotal - allocated.reduce((a, b) => a + b, 0);
  let i = 0;
  while (diff > 0) {
    allocated[i % n] += 1;
    diff -= 1;
    i += 1;
  }
  while (diff < 0) {
    const idx = allocated.findIndex((v) => v > 1);
    if (idx === -1) break;
    allocated[idx] -= 1;
    diff += 1;
  }
  return allocated;
}

function makeDiagram(family: ReturnType<typeof subjectFamily>, topic: string, idx: number): LocalExamDiagram {
  if (family === 'math') {
    const kinds: LocalExamDiagram[] = [
      { kind: 'triangle', title: `Figure ${idx}: Triangle (${topic})`, caption: 'Not drawn to scale.', labels: ['A', 'B', 'C', 'h'] },
      { kind: 'circle', title: `Figure ${idx}: Circle Geometry`, caption: 'Centre O with chord AB.', labels: ['O', 'r', 'Chord AB'] },
      { kind: 'rectangle', title: `Figure ${idx}: Rectangular Plot`, caption: 'Dimensions in metres.', labels: ['Length (x + 4) m', 'Width x m', 'Not drawn to scale'] },
      { kind: 'number_line', title: `Figure ${idx}: Number Line`, caption: 'Represent the given solution set.', labels: ['Marked points on number line'] },
    ];
    return kinds[(idx - 1) % kinds.length];
  }
  if (family === 'physics') {
    const kinds: LocalExamDiagram[] = [
      { kind: 'circuit', title: `Figure ${idx}: Simple D.C. Circuit`, caption: 'Standard laboratory setup.', labels: ['Cell (6 V)', 'Resistor R', 'I (A)', 'Switch K'] },
      { kind: 'wave', title: `Figure ${idx}: Transverse Wave Profile`, caption: 'Displacement against distance.', labels: ['Wavelength (λ)', 'A', 'Trough', 'Distance (m)'] },
      { kind: 'ray_diagram', title: `Figure ${idx}: Converging Lens Setup`, caption: 'Object placed beyond F.', labels: ['F', 'F', 'Object', 'Convex lens'] },
    ];
    return kinds[(idx - 1) % kinds.length];
  }
  if (family === 'chemistry') {
    return {
      kind: 'beaker_setup',
      title: `Figure ${idx}: Heating / Laboratory Apparatus`,
      caption: `Setup used to investigate ${topic}.`,
      labels: ['Thermometer', 'Solution', 'Beaker', 'Heat source'],
    };
  }
  if (family === 'biology') {
    return {
      kind: 'cell',
      title: `Figure ${idx}: Generalized Cell Structure`,
      caption: 'Observe the labeled organelles carefully.',
      labels: ['Nucleus', 'Mitochondrion', 'Vacuole', 'Membrane'],
    };
  }
  return {
    kind: 'bar_model',
    title: `Figure ${idx}: Conceptual Comparison (${topic})`,
    caption: 'Proportional breakdown model.',
    labels: ['Component A', 'Component B', 'Total = 100%'],
  };
}

function makeTable(family: ReturnType<typeof subjectFamily>, topic: string, idx: number): LocalExamTable {
  if (family === 'math') {
    return {
      caption: `Table ${idx}: Recorded values related to ${topic}`,
      headers: ['x', '0', '1', '2', '3', '4'],
      rows: [
        ['y = 2x + 1', '1', '3', '5', '7', '9'],
        ['y = x²', '0', '1', '4', '9', '16'],
      ],
    };
  }
  if (family === 'physics') {
    return {
      caption: `Table ${idx}: Experimental readings for ${topic}`,
      headers: ['Time (s)', '0', '2', '4', '6', '8'],
      rows: [
        ['Velocity (m/s)', '0', '6', '12', '12', '4'],
        ['Observation', 'At rest', 'Accelerating', 'Peak speed', 'Constant', 'Decelerating'],
      ],
    };
  }
  if (family === 'chemistry') {
    return {
      caption: `Table ${idx}: Titration / Reaction Data (${topic})`,
      headers: ['Reading', 'Trial 1', 'Trial 2', 'Trial 3'],
      rows: [
        ['Final burette reading (cm³)', '24.6', '48.8', '24.4'],
        ['Initial burette reading (cm³)', '0.0', '24.6', '0.2'],
        ['Volume used (cm³)', '—', '—', '—'],
      ],
    };
  }
  return {
    caption: `Table ${idx}: Study data on ${topic}`,
    headers: ['Category', 'Sample A', 'Sample B', 'Sample C'],
    rows: [
      ['Observation 1', 'Low', 'Moderate', 'High'],
      ['Recorded Value', '18', '34', '48'],
      ['Outcome', 'Developing', 'Stable', 'Strong'],
    ],
  };
}

function makeGraph(family: ReturnType<typeof subjectFamily>, topic: string, idx: number): LocalExamGraph {
  if (family === 'physics') {
    return {
      kind: 'velocity_time',
      title: `Graph ${idx}: Velocity–Time Graph (${topic})`,
      xLabel: 'Time (s)',
      yLabel: 'Velocity (m/s)',
      xMin: 0,
      xMax: 10,
      yMin: 0,
      yMax: 16,
      showGrid: true,
      series: [
        {
          label: 'Motion',
          color: '#1E3A8A',
          points: [
            { x: 0, y: 0 },
            { x: 4, y: 12 },
            { x: 7, y: 12 },
            { x: 10, y: 0 },
          ],
        },
      ],
    };
  }
  if (family === 'chemistry') {
    return {
      kind: 'titration',
      title: `Graph ${idx}: Reaction Progress Curve (${topic})`,
      xLabel: 'Volume Added (cm³)',
      yLabel: 'pH / Reading',
      xMin: 0,
      xMax: 30,
      yMin: 0,
      yMax: 14,
      showGrid: true,
      series: [
        {
          label: 'pH Curve',
          color: '#1E3A8A',
          points: [
            { x: 0, y: 2 },
            { x: 10, y: 2.8 },
            { x: 14, y: 4.2 },
            { x: 15, y: 7 },
            { x: 16, y: 10.2 },
            { x: 20, y: 11.8 },
            { x: 30, y: 12.6 },
          ],
        },
      ],
    };
  }
  if (family === 'math') {
    return {
      kind: 'parabola',
      title: `Graph ${idx}: Quadratic Curve y = x² - 4x + 3`,
      xLabel: 'x',
      yLabel: 'y',
      xMin: -1,
      xMax: 5,
      yMin: -2,
      yMax: 8,
      showGrid: true,
      series: [
        {
          label: 'y = x² - 4x + 3',
          color: '#1E3A8A',
          points: [
            { x: 0, y: 3 },
            { x: 1, y: 0 },
            { x: 2, y: -1 },
            { x: 3, y: 0 },
            { x: 4, y: 3 },
            { x: 5, y: 8 },
          ],
        },
      ],
    };
  }
  return {
    kind: 'line',
    title: `Graph ${idx}: Trend Analysis (${topic})`,
    xLabel: 'Period',
    yLabel: 'Index Score',
    xMin: 0,
    xMax: 5,
    yMin: 0,
    yMax: 60,
    showGrid: true,
    series: [
      {
        label: 'Measured Trend',
        color: '#1E3A8A',
        points: [
          { x: 1, y: 18 },
          { x: 2, y: 26 },
          { x: 3, y: 34 },
          { x: 4, y: 42 },
          { x: 5, y: 50 },
        ],
      },
    ],
  };
}

function buildMcqQuestion(
  num: number,
  marks: number,
  topic: string,
  subject: string,
  curriculum: 'CBC' | '844',
  className: string,
  family: ReturnType<typeof subjectFamily>,
): LocalExamQuestion {
  const templates = [
    {
      prompt: `Which of the following best describes a core concept of **${topic}** studied in ${className} ${subject}?`,
      options: [
        `A. It applies systematic reasoning and verifiable evidence to explain ${topic}.`,
        `B. It relies purely on unverified opinion without referencing subject principles.`,
        `C. It ignores measurable quantities and foundational terminology.`,
        `D. It applies only outside the ${curriculum === 'CBC' ? 'CBC / CBE' : '8-4-4'} curriculum framework.`,
      ],
      guide: `Correct Answer: A (${marks} mk). Sound understanding of ${topic} links accurate definitions with verifiable reasoning.`,
    },
    {
      prompt: `During a classroom assessment on **${topic}**, a learner is expected to verify their solution. What is the MOST appropriate step?`,
      options: [
        `A. Skip intermediate steps to save time.`,
        `B. Cross-check key assumptions, units, and evidence against the principles of ${topic}.`,
        `C. Copy the first estimated value without testing it.`,
        `D. Replace standard ${subject} notation with informal guesses.`,
      ],
      guide: `Correct Answer: B (${marks} mk). Validating assumptions, units, and evidence ensures precision in ${subject}.`,
    },
    {
      prompt: `Which real-world scenario MOST directly demonstrates the practical importance of **${topic}**?`,
      options: [
        `A. Guessing an outcome without observing any data.`,
        `B. Repeating an error after identifying the correct rule.`,
        `C. Solving an everyday problem using the methods taught under ${topic}.`,
        `D. Ignoring safety, accuracy, and standard procedures.`,
      ],
      guide: `Correct Answer: C (${marks} mk). Practical transfer is central to mastering ${topic} in ${className}.`,
    },
    {
      prompt: family === 'math'
        ? `A student simplifies an expression drawn from **${topic}**. If the initial value is 12 and increases by 25%, what is the resulting value?`
        : family === 'physics'
          ? `In an experiment connected to **${topic}**, which instrument reading should be recorded carefully to minimize parallax error?`
          : family === 'chemistry'
            ? `When performing a laboratory test linked to **${topic}**, which safety rule must ALWAYS be observed first?`
            : `Which statement is TRUE regarding effective analysis of **${topic}** in ${subject}?`,
      options: family === 'math'
        ? ['A. 14', 'B. 15', 'C. 16', 'D. 18']
        : family === 'physics'
          ? [
              'A. Read the scale with your eye directly perpendicular to the marking.',
              'B. Read the scale from an oblique angle to save time.',
              'C. Estimate the reading without checking zero error.',
              'D. Record units only at the end of the term.',
            ]
          : family === 'chemistry'
            ? [
                'A. Taste unknown reagents to confirm their identity.',
                'B. Point heated test tubes toward neighboring learners.',
                'C. Wear protective eye gear and follow the written laboratory procedure.',
                'D. Leave reagent bottles open throughout the lesson.',
              ]
            : [
                `A. Conclusions must be supported by clear evidence from ${topic}.`,
                `B. Key terms from ${topic} may be used interchangeably without meaning.`,
                `C. One example proves every rule regardless of context.`,
                `D. Structure and clarity are unnecessary when answering.`,
              ],
      guide: family === 'math'
        ? `Correct Answer: B — 15 (${marks} mk). Working: 25% of 12 = 3; 12 + 3 = 15.`
        : family === 'physics'
          ? `Correct Answer: A (${marks} mk). Keeping line of sight perpendicular removes parallax error.`
          : family === 'chemistry'
            ? `Correct Answer: C (${marks} mk). Standard lab safety prioritizes eye protection and following procedure.`
            : `Correct Answer: A (${marks} mk). Evidence-based reasoning is awarded full marks.`,
    },
  ];

  const picked = templates[(num - 1) % templates.length];
  return {
    number: String(num),
    marks,
    type: 'mcq',
    prompt: picked.prompt.replace(/\*\*/g, ''),
    options: picked.options,
    markingGuide: picked.guide,
  };
}

function buildStructuredQuestion(
  num: number,
  totalQMarks: number,
  topic: string,
  subject: string,
  curriculum: 'CBC' | '844',
  className: string,
  family: ReturnType<typeof subjectFamily>,
  opts: {
    attachDiagram?: boolean;
    attachTable?: boolean;
    attachGraph?: boolean;
    assetIdx: number;
  },
): LocalExamQuestion {
  const splitParts = (sum: number): [number, number, number] => {
    if (sum <= 2) return [1, Math.max(1, sum - 1), 0];
    if (sum === 3) return [1, 2, 0];
    if (sum === 4) return [1, 2, 1];
    const a = Math.max(1, Math.floor(sum * 0.25));
    const b = Math.max(2, Math.floor(sum * 0.4));
    const c = Math.max(1, sum - a - b);
    return [a, b, c];
  };

  const [mA, mB, mC] = splitParts(totalQMarks);
  const diagram = opts.attachDiagram ? makeDiagram(family, topic, opts.assetIdx) : undefined;
  const table = opts.attachTable ? makeTable(family, topic, opts.assetIdx) : undefined;
  const graph = opts.attachGraph ? makeGraph(family, topic, opts.assetIdx) : undefined;

  let leadPrompt = `Answer the following question on ${topic} (${className} ${subject}):`;
  if (diagram) {
    leadPrompt = `Study ${diagram.title} below relating to ${topic}, then answer the questions that follow.`;
  } else if (graph) {
    leadPrompt = `Examine ${graph.title} shown below for ${topic}, and answer the questions that follow.`;
  } else if (table) {
    leadPrompt = `Use the data presented in ${table.caption || `Table ${opts.assetIdx}`} to answer the questions on ${topic}.`;
  }

  const subParts: LocalExamSubPart[] = [
    {
      label: '(a)',
      text: `Define the term "${topic}" or state one key principle associated with it in ${subject}.`,
      marks: mA,
      lines: Math.max(2, mA + 1),
    },
    {
      label: '(b)',
      text: graph
        ? `From the graph, describe the trend observed and calculate/determine the key value between two consecutive points.`
        : table
          ? `Using the table provided, complete or interpret the missing relationship and explain your working clearly.`
          : diagram
            ? `Identify the labeled feature(s) in the diagram and explain their role in ${topic}.`
            : `Explain TWO important applications or properties of ${topic} relevant to ${className} learners.`,
      marks: mB,
      lines: Math.max(3, mB + 1),
    },
  ];

  if (mC > 0) {
    subParts.push({
      label: '(c)',
      text:
        curriculum === 'CBC'
          ? `Propose a practical competency-based activity or real-life solution showing how your community can benefit from ${topic}.`
          : `Evaluate a common challenge encountered when applying ${topic} and suggest a clear corrective measure.`,
      marks: mC,
      lines: Math.max(3, mC + 1),
    });
  }

  const guideLines = [
    `(a) [${mA} mk]: Award for an accurate definition or valid fundamental principle of ${topic}.`,
    `(b) [${mB} mk]: Award for ${graph ? 'correct trend interpretation + accurate reading/calculation from axes' : table ? 'correct extraction/computation from table rows' : diagram ? 'accurate labeling and functional explanation' : 'two distinct, well-explained applications or properties'} (1 mk per valid point / step).`,
  ];
  if (mC > 0) {
    guideLines.push(
      `(c) [${mC} mk]: Award for a coherent, contextually accurate ${curriculum === 'CBC' ? 'practical application / solution' : 'evaluation and justified remedy'}.`,
    );
  }

  return {
    number: String(num),
    marks: totalQMarks,
    type: 'structured',
    prompt: leadPrompt,
    subParts,
    table,
    graph,
    diagram,
    markingGuide: guideLines.join(' '),
  };
}

export function generateLocalExamPaper(input: LocalExamInput): LocalExamPaper {
  const safeSubject = input.subject.trim() || 'Mathematics';
  const safeClass = input.className.trim() || 'Grade 10';
  const safeTitle = input.assessmentName.trim() || 'End of Term Examination';
  const safeTotalMarks = Math.max(10, Math.min(200, Math.round(Number(input.totalMarks) || 50)));
  const topics = parseTopics(input.topics, safeSubject);
  const family = subjectFamily(safeSubject);

  const requestedTotalQ = Math.max(2, Math.min(60, Math.round(Number(input.totalQuestionsCount) || 10)));

  let mcqCount = 0;
  let structCount = 0;

  if (input.format === 'mcq') {
    mcqCount = requestedTotalQ;
    structCount = 0;
  } else if (input.format === 'structured') {
    mcqCount = 0;
    structCount = requestedTotalQ;
  } else {
    const parsedMcq = parseRangeCount(input.mcqRange);
    const parsedStruct = parseRangeCount(input.structRange);
    if (parsedMcq > 0 && parsedStruct > 0) {
      mcqCount = parsedMcq;
      structCount = parsedStruct;
    } else {
      mcqCount = Math.max(2, Math.floor(requestedTotalQ / 2));
      structCount = Math.max(2, requestedTotalQ - mcqCount);
    }
  }

  const weights: number[] = [
    ...Array.from({ length: mcqCount }, () => 1),
    ...Array.from({ length: structCount }, () => 4),
  ];
  const marksAllocation = distributeMarks(safeTotalMarks, weights);

  const sections: LocalExamSection[] = [];
  let qNum = 1;
  let assetCounter = 1;

  if (mcqCount > 0) {
    const mcqQuestions: LocalExamQuestion[] = [];
    for (let i = 0; i < mcqCount; i++) {
      const topic = topics[i % topics.length];
      mcqQuestions.push(
        buildMcqQuestion(qNum, marksAllocation[qNum - 1], topic, safeSubject, input.curriculum, safeClass, family),
      );
      qNum += 1;
    }
    sections.push({
      name: input.format === 'mixed' ? 'SECTION A: Multiple Choice Questions' : 'Multiple Choice Questions',
      instructions: `Answer ALL questions in this section. Circle or write the letter of the BEST answer (A, B, C, or D).`,
      questions: mcqQuestions,
    });
  }

  if (structCount > 0) {
    const structQuestions: LocalExamQuestion[] = [];
    let diagramUsed = false;
    let tableUsed = false;
    let graphUsed = false;

    for (let i = 0; i < structCount; i++) {
      const topic = topics[(i + mcqCount) % topics.length];
      const attachDiagram = Boolean(input.includeDiagrams) && !diagramUsed && i === 0;
      const attachTable = Boolean(input.includeTables) && !tableUsed && (i === 1 || (structCount === 1 && !attachDiagram));
      const attachGraph = Boolean(input.includeGraphs) && !graphUsed && (i === 2 || (structCount === 2 && !tableUsed));

      if (attachDiagram) diagramUsed = true;
      if (attachTable) tableUsed = true;
      if (attachGraph) graphUsed = true;

      structQuestions.push(
        buildStructuredQuestion(
          qNum,
          marksAllocation[qNum - 1],
          topic,
          safeSubject,
          input.curriculum,
          safeClass,
          family,
          {
            attachDiagram,
            attachTable,
            attachGraph,
            assetIdx: attachDiagram || attachTable || attachGraph ? assetCounter++ : assetCounter,
          },
        ),
      );
      qNum += 1;
    }

    sections.push({
      name: input.format === 'mixed' ? 'SECTION B: Structured & Applied Questions' : 'Structured Questions',
      instructions: `Answer ALL questions in the spaces provided. Show all your working clearly and write neatly.`,
      questions: structQuestions,
    });
  }

  const instructions = [
    `Write your full name, admission number, and class in the spaces provided on the cover page.`,
    `This paper consists of ${sections.length} section(s) carrying a total of ${safeTotalMarks} marks.`,
    `Curriculum Alignment: ${input.curriculum === 'CBC' ? 'CBC / CBE (Competency-Based)' : '8-4-4'}. Time Allowed: ${input.duration || '2 Hours'}.`,
    `Answer ALL questions clearly in English${safeSubject.toLowerCase().includes('kiswahili') ? ' / Kiswahili where indicated' : ''}.`,
  ];
  if (input.description?.trim()) {
    instructions.push(`Teacher Note: ${input.description.trim()}`);
  }

  return {
    title: safeTitle,
    subject: safeSubject,
    className: safeClass,
    curriculum: input.curriculum,
    term: input.term,
    duration: input.duration || '2 Hours',
    totalMarks: safeTotalMarks,
    instructions,
    sections,
    modelUsed: 'built-in-exam-builder',
  };
}

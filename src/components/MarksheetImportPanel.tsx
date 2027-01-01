import React, { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import { Upload, Download, CheckCircle2, AlertTriangle, FileSpreadsheet } from 'lucide-react';
import { SchoolData, SessionIdentity } from '../types/kirwa';
import { appendAudit, uid } from '../lib/storage';
import { computeGrade, computePct } from '../lib/grading';
import { Button, Panel, useUI } from './UI';

interface ParsedRowValidation {
  rowNum: number;
  adm: string;
  name: string;
  scores: Record<string, number>;
  issues: string[];
  valid: boolean;
}

export function MarksheetImportPanel({
  school,
  session,
  activeClass,
  selectedExam,
  outOf,
  onUpdate,
}: {
  school: SchoolData;
  session: SessionIdentity;
  activeClass: string;
  selectedExam: string;
  outOf: number;
  onUpdate: (next: SchoolData) => void;
}) {
  const { toast } = useUI();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [fileName, setFileName] = useState('');
  const [headers, setHeaders] = useState<string[]>([]);
  const [admCol, setAdmCol] = useState<string>('');
  const [mappedSubjects, setMappedSubjects] = useState<Record<string, string>>({});
  const [rawRows, setRawRows] = useState<Array<Record<string, unknown>>>([]);

  const clsObj = school.classes[activeClass];
  const subjects = clsObj?.subjects || [];
  const learners = useMemo(() => (clsObj ? Object.values(clsObj.students) : []), [clsObj]);

  function downloadTemplate() {
    if (!clsObj || subjects.length === 0) {
      toast('Select a class with subjects first.', 'error');
      return;
    }
    const headerRow = ['ADM', 'NAME', ...subjects];
    const dataRows = learners.map((st) => [st.adm, st.name, ...subjects.map(() => '')]);
    const ws = XLSX.utils.aoa_to_sheet([headerRow, ...dataRows]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, activeClass.slice(0, 30) || 'Marksheet');
    XLSX.writeFile(wb, `${activeClass.replace(/\s+/g, '_')}_Marksheet_Template.xlsx`);
    toast('Blank Excel template downloaded.', 'success');
  }

  function processFile(file: File) {
    if (!clsObj) {
      toast('Select a valid class first.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const data = new Uint8Array(ev.target?.result as ArrayBuffer);
        const wb = XLSX.read(data, { type: 'array' });
        const sheetName = wb.SheetNames[0];
        const ws = wb.Sheets[sheetName];
        const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' });
        if (json.length === 0) {
          toast('The uploaded sheet is empty.', 'error');
          return;
        }
        const cols = Object.keys(json[0]);
        setFileName(file.name);
        setHeaders(cols);
        setRawRows(json);

        // Auto-detect ADM column
        const detectedAdm =
          cols.find((c) => /^(adm|admno|admission|admission\s*no|reg)/i.test(c.trim())) || cols[0];
        setAdmCol(detectedAdm);

        // Auto-map subjects by fuzzy/exact header matching
        const nextMap: Record<string, string> = {};
        subjects.forEach((sub) => {
          const sLow = sub.toLowerCase();
          const match = cols.find((c) => {
            const cLow = c.trim().toLowerCase();
            return cLow === sLow || cLow.includes(sLow.slice(0, 4)) || sLow.includes(cLow.slice(0, 4));
          });
          if (match && match !== detectedAdm) {
            nextMap[sub] = match;
          }
        });
        setMappedSubjects(nextMap);
        toast(`Loaded ${json.length} rows from ${file.name}. Review validation below.`, 'info');
      } catch {
        toast('Could not read file. Upload a valid .xlsx, .xls, or .csv marksheet.', 'error');
      }
    };
    reader.readAsArrayBuffer(file);
  }

  const validations: ParsedRowValidation[] = useMemo(() => {
    if (!clsObj || rawRows.length === 0 || !admCol) return [];
    const seenAdms = new Set<string>();
    const maxScore = Number.isFinite(outOf) && outOf > 0 ? outOf : 100;

    return rawRows.map((row, idx) => {
      const adm = String(row[admCol] ?? '').trim();
      const issues: string[] = [];
      const student = clsObj.students[adm];
      if (!adm) issues.push('Missing ADM');
      else if (!student) issues.push('Unknown ADM');
      else if (seenAdms.has(adm)) issues.push('Duplicate ADM');
      if (adm) seenAdms.add(adm);

      const scores: Record<string, number> = {};
      Object.entries(mappedSubjects).forEach(([sub, col]) => {
        if (!col) return;
        const val = row[col];
        if (val === '' || val === null || val === undefined) return;
        const num = Number(val);
        if (!Number.isFinite(num)) {
          issues.push(`${sub}: non-numeric`);
        } else if (num < 0 || num > maxScore) {
          issues.push(`${sub}: out of range (0-${maxScore})`);
        } else {
          scores[sub] = num;
        }
      });

      return {
        rowNum: idx + 2,
        adm,
        name: student?.name || String(row['NAME'] || row['Name'] || '—'),
        scores,
        issues,
        valid: issues.length === 0 && Object.keys(scores).length > 0,
      };
    });
  }, [rawRows, admCol, mappedSubjects, clsObj, outOf]);

  const validRows = validations.filter((r) => r.valid);
  const issueRows = validations.filter((r) => r.issues.length > 0);

  function commitImport() {
    if (school.locked) {
      toast('Marks entry is currently locked by the Head of Examination.', 'error');
      return;
    }
    if (!clsObj || !selectedExam.trim()) {
      toast('Select an assessment cycle first.', 'error');
      return;
    }
    if (validRows.length === 0) {
      toast('No valid rows ready to import.', 'error');
      return;
    }

    const maxScore = Number.isFinite(outOf) && outOf > 0 ? outOf : 100;
    const updatedStudents = { ...clsObj.students };
    let scoreCount = 0;

    validRows.forEach((vr) => {
      const st = updatedStudents[vr.adm];
      if (!st) return;
      const stuMarks = { ...(st.marks || {}) };
      const examMarks = { ...(stuMarks[selectedExam] || {}) };
      Object.entries(vr.scores).forEach(([sub, raw]) => {
        const pct = computePct(raw, maxScore);
        examMarks[sub] = {
          raw,
          outOf: maxScore,
          pct,
          grade: computeGrade(pct, clsObj.system, school.gradingScale),
          updatedAt: new Date().toISOString(),
        };
        scoreCount += 1;
      });
      stuMarks[selectedExam] = examMarks;
      updatedStudents[vr.adm] = { ...st, marks: stuMarks };
    });

    const exams = school.exams.some((e) => e.name === selectedExam)
      ? school.exams
      : [
          ...school.exams,
          {
            id: uid('ex'),
            name: selectedExam,
            term: school.profile.term || 'Term 1',
            type: 'Regular' as const,
            date: new Date().toLocaleDateString(),
          },
        ];

    const next: SchoolData = {
      ...school,
      exams,
      classes: {
        ...school.classes,
        [activeClass]: { ...clsObj, students: updatedStudents },
      },
    };
    onUpdate(
      appendAudit(
        next,
        session,
        'Imported Excel/CSV marksheet',
        `${activeClass} · ${selectedExam} · ${validRows.length} learners (${scoreCount} scores)`,
      ),
    );
    setRawRows([]);
    setFileName('');
    toast(`Imported ${scoreCount} marks for ${validRows.length} learners.`, 'success');
  }

  return (
    <Panel
      title="Smart Excel / CSV Marksheet Import"
      subtitle={`Upload a spreadsheet to bulk-import scores for ${activeClass || 'selected class'} · ${selectedExam || 'selected exam'} (out of ${outOf}).`}
      actions={
        <Button variant="secondary" size="sm" onClick={downloadTemplate}>
          <Download className="h-3.5 w-3.5" />
          Download Template (.xlsx)
        </Button>
      }
    >
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const f = e.dataTransfer.files?.[0];
          if (f) processFile(f);
        }}
        onClick={() => fileRef.current?.click()}
        className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-7 text-center transition-colors cursor-pointer ${
          dragging
            ? 'border-[#1E3A8A] bg-teal-50/70'
            : 'border-slate-300 bg-[#F8FAFC] hover:border-[#1E3A8A]/60'
        }`}
      >
        <input
          ref={fileRef}
          type="file"
          accept=".xlsx,.xls,.csv"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) processFile(f);
            e.target.value = '';
          }}
        />
        <FileSpreadsheet className="h-8 w-8 text-[#1E3A8A]" />
        <p className="mt-2 text-sm font-semibold text-[#111827]">
          {fileName || 'Drag & drop an Excel (.xlsx) or CSV marksheet here'}
        </p>
        <p className="mt-1 text-xs text-slate-500">
          Auto-maps ADM & subject columns, catches duplicates, unknown ADMs, and out-of-range marks before import.
        </p>
      </div>

      {rawRows.length > 0 && (
        <div className="mt-4 space-y-4">
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="text-xs font-semibold text-slate-700">
              ADM Column
              <select
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                value={admCol}
                onChange={(e) => setAdmCol(e.target.value)}
              >
                {headers.map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
            </label>
            {subjects.map((sub) => (
              <label key={sub} className="text-xs font-semibold text-slate-700">
                {sub}
                <select
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                  value={mappedSubjects[sub] || ''}
                  onChange={(e) =>
                    setMappedSubjects((prev) => ({ ...prev, [sub]: e.target.value }))
                  }
                >
                  <option value="">— Skip —</option>
                  {headers.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 text-xs font-semibold">
              <span className="inline-flex items-center gap-1.5 text-emerald-700">
                <CheckCircle2 className="h-4 w-4" />
                {validRows.length} valid learner row(s)
              </span>
              {issueRows.length > 0 && (
                <span className="inline-flex items-center gap-1.5 text-amber-700">
                  <AlertTriangle className="h-4 w-4" />
                  {issueRows.length} row(s) with issues (will be skipped)
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setRawRows([]);
                  setFileName('');
                }}
              >
                Clear
              </Button>
              <Button size="sm" onClick={commitImport} disabled={validRows.length === 0}>
                <Upload className="h-3.5 w-3.5" />
                Import {validRows.length} Valid Row(s)
              </Button>
            </div>
          </div>

          <div className="max-h-60 overflow-auto rounded-xl border border-slate-200">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 bg-slate-100 text-slate-600">
                <tr>
                  <th className="px-3 py-2">Row</th>
                  <th className="px-3 py-2">ADM</th>
                  <th className="px-3 py-2">Learner</th>
                  <th className="px-3 py-2">Parsed Scores</th>
                  <th className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {validations.slice(0, 60).map((vr) => (
                  <tr
                    key={`${vr.rowNum}-${vr.adm}`}
                    className={vr.issues.length > 0 ? 'bg-amber-50/70' : ''}
                  >
                    <td className="px-3 py-2 font-mono">{vr.rowNum}</td>
                    <td className="px-3 py-2 font-mono font-semibold">{vr.adm || '—'}</td>
                    <td className="px-3 py-2">{vr.name}</td>
                    <td className="px-3 py-2 font-mono">
                      {Object.entries(vr.scores)
                        .map(([k, v]) => `${k.slice(0, 4)}:${v}`)
                        .join(', ') || '—'}
                    </td>
                    <td className="px-3 py-2">
                      {vr.issues.length > 0 ? (
                        <span className="font-semibold text-amber-800">{vr.issues.join(' · ')}</span>
                      ) : vr.valid ? (
                        <span className="font-semibold text-emerald-700">Ready</span>
                      ) : (
                        <span className="text-slate-400">No scores</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Panel>
  );
}

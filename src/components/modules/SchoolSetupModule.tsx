import React, { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { systemLabel } from '../../lib/grading';
import { appendAudit } from '../../lib/storage';
import {
  CurriculumSystem,
  PATHWAYS,
  SchoolData,
  SessionIdentity,
  TERMS,
} from '../../types/kirwa';
import {
  Button,
  DataTable,
  Field,
  PageHeader,
  Panel,
  inputCls,
  selectCls,
  textareaCls,
  useUI,
} from '../UI';

function compressLogo(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file'));
      img.onload = () => {
        const max = 160;
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(String(reader.result));
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.78));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function SchoolSetupModule({
  school,
  session,
  onUpdate,
}: {
  school: SchoolData;
  session: SessionIdentity;
  onUpdate: (next: SchoolData) => void;
}) {
  const { toast, confirm } = useUI();

  const [name, setName] = useState(school.profile.name || school.name);
  const [motto, setMotto] = useState(school.profile.motto || '');
  const [email, setEmail] = useState(school.profile.email || school.hoe.email);
  const [phone, setPhone] = useState(school.profile.phone || '');
  const [county, setCounty] = useState(school.profile.county || school.county || '');
  const [term, setTerm] = useState(school.profile.term || 'Term 1');
  const [logo, setLogo] = useState(school.profile.logo || '');

  const [className, setClassName] = useState('');
  const [system, setSystem] = useState<CurriculumSystem>('CBC');
  const [pathway, setPathway] = useState<string>(PATHWAYS[0]);
  const [subjectsText, setSubjectsText] = useState('');

  async function handleLogoChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressLogo(file);
      setLogo(compressed);
      toast('Logo ready. Click Save School Profile to apply.', 'info');
    } catch {
      toast('Could not process that image file.', 'error');
    }
  }

  function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      toast('School name cannot be empty.', 'error');
      return;
    }
    const next: SchoolData = {
      ...school,
      name: name.trim(),
      county: county.trim(),
      profile: {
        name: name.trim(),
        motto: motto.trim(),
        email: email.trim(),
        phone: phone.trim(),
        county: county.trim(),
        term,
        logo,
      },
    };
    onUpdate(appendAudit(next, session, 'Updated school profile', name.trim()));
    toast('School profile saved.', 'success');
  }

  function handleAddClass(e: React.FormEvent) {
    e.preventDefault();
    const cn = className.trim();
    const subjects = Array.from(
      new Set(
        subjectsText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    );
    if (!cn || subjects.length === 0) {
      toast('Enter a class name and at least one subject.', 'error');
      return;
    }
    if (school.classes[cn]) {
      toast(`Class "${cn}" already exists.`, 'error');
      return;
    }
    const next: SchoolData = {
      ...school,
      classes: {
        ...school.classes,
        [cn]: {
          system,
          pathway: system === 'CBC' ? pathway : '',
          subjects,
          students: {},
          teacherEmail: session.email,
        },
      },
    };
    onUpdate(appendAudit(next, session, 'Added class stream', cn));
    setClassName('');
    setSubjectsText('');
    toast(`Class "${cn}" registered.`, 'success');
  }

  async function handleDeleteClass(cn: string) {
    const ok = await confirm({
      title: `Delete ${cn}?`,
      description: `This permanently removes ${cn} and its learner roster (${Object.keys(school.classes[cn]?.students || {}).length} learners).`,
      confirmLabel: 'Delete Class',
      danger: true,
    });
    if (!ok) return;
    const classes = { ...school.classes };
    delete classes[cn];
    onUpdate(appendAudit({ ...school, classes }, session, 'Deleted class stream', cn));
    toast(`Deleted ${cn}.`, 'success');
  }

  const classEntries = Object.entries(school.classes);

  return (
    <div className="space-y-6">
      <PageHeader
        title="School Setup"
        description="Manage school branding, current academic term, and registered classes or streams."
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Panel title="School Profile">
          <form onSubmit={handleSaveProfile} className="space-y-4">
            <Field label="Official School Name">
              <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} required />
            </Field>
            <Field label="School Motto">
              <input className={inputCls} value={motto} onChange={(e) => setMotto(e.target.value)} />
            </Field>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Official Email">
                <input
                  className={inputCls}
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </Field>
              <Field label="Contact Phone">
                <input
                  className={inputCls}
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
              </Field>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="County">
                <input className={inputCls} value={county} onChange={(e) => setCounty(e.target.value)} />
              </Field>
              <Field label="Current Term">
                <select className={selectCls} value={term} onChange={(e) => setTerm(e.target.value)}>
                  {TERMS.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </Field>
            </div>
            <Field label="School Logo (optional, resized for fast loading)">
              <div className="flex items-center gap-3">
                {logo && (
                  <img
                    src={logo}
                    alt="School logo preview"
                    className="h-12 w-12 rounded-lg border border-slate-200 object-contain p-1"
                  />
                )}
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleLogoChange}
                  className="text-xs text-slate-600"
                />
              </div>
            </Field>
            <Button type="submit">Save School Profile</Button>
          </form>
        </Panel>

        <Panel title="Add Class or Stream" subtitle="CBC/CBE and 8-4-4 classes are tracked separately.">
          <form onSubmit={handleAddClass} className="space-y-4">
            <Field label="Class Identifier" hint="Example: Grade 10 East or Form 2 West">
              <input
                className={inputCls}
                value={className}
                onChange={(e) => setClassName(e.target.value)}
                placeholder="Grade 10 East"
                required
              />
            </Field>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Curriculum">
                <select
                  className={selectCls}
                  value={system}
                  onChange={(e) => setSystem(e.target.value as CurriculumSystem)}
                >
                  <option value="CBC">CBC / CBE</option>
                  <option value="844">8-4-4</option>
                </select>
              </Field>
              {system === 'CBC' && (
                <Field label="Pathway">
                  <select
                    className={selectCls}
                    value={pathway}
                    onChange={(e) => setPathway(e.target.value)}
                  >
                    {PATHWAYS.map((p) => (
                      <option key={p}>{p}</option>
                    ))}
                  </select>
                </Field>
              )}
            </div>
            <Field label="Subjects (comma separated)">
              <textarea
                className={textareaCls}
                rows={3}
                value={subjectsText}
                onChange={(e) => setSubjectsText(e.target.value)}
                placeholder="English, Kiswahili, Mathematics, Integrated Science"
                required
              />
            </Field>
            <Button type="submit">Register Class Stream</Button>
          </form>
        </Panel>
      </div>

      <Panel title="Registered Classes" subtitle={`${classEntries.length} class stream(s)`}>
        <DataTable
          headers={['Class', 'Curriculum', 'Pathway', 'Subjects', 'Learners', 'Action']}
          numericCols={[4]}
          rows={classEntries.map(([cn, c]) => [
            <span key={cn} className="font-semibold">{cn}</span>,
            systemLabel(c.system),
            c.system === 'CBC' ? c.pathway || '—' : '—',
            <span key={`${cn}-sub`} className="text-xs text-slate-600">{c.subjects.join(', ')}</span>,
            Object.keys(c.students).length,
            <Button
              key={`${cn}-del`}
              variant="ghost"
              size="sm"
              onClick={() => handleDeleteClass(cn)}
              className="text-red-700 hover:bg-red-50 hover:text-red-800"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete
            </Button>,
          ])}
          emptyText="No classes registered yet. Use the form above to add your first class stream."
        />
      </Panel>
    </div>
  );
}

import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { api, fmtDateTime, type AuditEntry, type Department } from '../api';
import { useAuth } from '../auth';
import { ErrorBox, PageHead, Stat, useLoad } from '../components/ui';
import { modules } from '../departments';
import { exportWorkbook } from '../excel';
import { activitySheet } from './Activity';

export default function DepartmentHome() {
  const { slug = '' } = useParams();
  const { user } = useAuth();
  const { data, error } = useLoad(() => api<{ department: Department }>(`/departments/${slug}`), [slug]);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  if (error) return <ErrorBox error={error} />;
  if (!data) return <p className="muted">Loading…</p>;
  const d = data.department;
  const mod = modules[d.slug];

  const doExport = async () => {
    setExporting(true);
    setExportError(null);
    try {
      const sheets = mod ? await mod.exportSheets(d) : [];
      const { entries } = await api<{ entries: AuditEntry[] }>(`/audit?department_id=${d.id}&limit=5000`);
      sheets.push(activitySheet(entries));
      await exportWorkbook(d.name, user!.role === 'admin' ? 'Admin export' : `Exported by ${user!.name}`, sheets);
    } catch (e) {
      setExportError((e as Error).message);
    } finally {
      setExporting(false);
    }
  };

  return (
    <>
      <PageHead title={d.name} sub={d.description}>
        <button className="btn tan" onClick={doExport} disabled={exporting}>
          {exporting ? 'Preparing…' : 'Export to Excel'}
        </button>
      </PageHead>
      <ErrorBox error={exportError} />
      {mod ? <mod.Home department={d} /> : <Pending department={d} />}
    </>
  );
}

function Pending({ department }: { department: Department }) {
  const { data } = useLoad(
    () => api<{ entries: AuditEntry[] }>(`/audit?department_id=${department.id}&limit=5`),
    [department.id],
  );
  return (
    <>
      <div className="grid grid-3" style={{ marginBottom: 16 }}>
        <Stat label="Status" value="Setting up" detail="Workflow being built from your Excel files" tone="tan" />
        <Stat label="Records" value="0" detail="Data entry opens once the module is live" tone="teal" />
        <Stat label="Last activity" value={data?.entries[0] ? fmtDateTime(data.entries[0].at).split(',')[0] : '—'} />
      </div>
      <div className="card empty">
        <h3>The {department.name} workflow is being set up</h3>
        <p>
          Its screens, dashboard and export are being built from the department's current Excel sheets.
          <br />
          This page becomes the department's daily workspace once it is ready.
        </p>
      </div>
    </>
  );
}

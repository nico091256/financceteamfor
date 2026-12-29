import { useEffect, useState } from 'react';
import type { Lang } from '../types/erp';
import { safeJson } from '../utils/api';
import { t } from '../utils/i18n';

interface SpecJson {
  project_meta: {
    title_uz: string;
    title_en: string;
    organization: string;
    department: string;
    version: string;
    date: string;
  };
  executive_summary: {
    problem_statement: string;
    solution_overview: string;
    core_kpi_impact: Record<string, string>;
  };
  roles_and_access_control: Array<{
    role: string;
    name_uz: string;
    level: string;
    devices: string;
    permissions: string[];
  }>;
  database_schema_erd: {
    tables: Array<{
      table_name: string;
      description: string;
      columns: Array<{ name: string; type: string; constraints: string }>;
    }>;
  };
  implementation_roadmap: Array<{
    phase_num: number;
    name_uz: string;
    duration_weeks: number;
    deliverables: string[];
  }>;
}

interface ArchitectureViewProps {
  lang: Lang;
}

export function ArchitectureView({ lang }: ArchitectureViewProps) {
  const [spec, setSpec] = useState<SpecJson | null>(null);
  const [subTab, setSubTab] = useState<'roles' | 'schema' | 'roadmap'>('roles');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/spec')
      .then((res) => {
        if (!res.ok) throw new Error('Failed to load specification.');
        return safeJson<SpecJson>(res);
      })
      .then((json: SpecJson) => setSpec(json))
      .catch((err) => setError(err instanceof Error ? err.message : 'Error loading spec.'));
  }, []);

  if (error) {
    return (
      <div className="bg-white border border-[#E2E6EC] p-6 text-sm text-red-700">{error}</div>
    );
  }
  if (!spec) {
    return (
      <div className="bg-white border border-[#E2E6EC] p-6 text-sm text-slate-500">
        {t('Архитектура спецификацияси юкланмоқда...', 'Loading architecture specification...', lang)}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <section className="bg-white border border-[#E2E6EC] p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-3xl">
            <div className="text-xs text-slate-500 font-mono">
              {spec.project_meta.organization} · {spec.project_meta.date}
            </div>
            <h2 className="mt-1 text-base font-semibold text-slate-900">
              {lang === 'uz' ? spec.project_meta.title_uz : spec.project_meta.title_en}
            </h2>
            <p className="mt-2 text-xs text-slate-600 leading-relaxed">
              {spec.executive_summary.solution_overview}
            </p>
          </div>
          <div className="flex items-center gap-1 p-0.5 bg-slate-100 border border-[#E2E6EC]">
            {(
              [
                { id: 'roles', uz: 'Роллар (RBAC)', en: 'Roles (RBAC)' },
                { id: 'schema', uz: 'База (10 жадвал)', en: 'ERD (10 tables)' },
                { id: 'roadmap', uz: 'Йўл харитаси', en: 'Roadmap' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                  subTab === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t(tab.uz, tab.en, lang)}
              </button>
            ))}
          </div>
        </div>
      </section>

      {subTab === 'roles' && (
        <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {spec.roles_and_access_control.map((role) => (
            <div key={role.role} className="bg-white border border-[#E2E6EC] p-5 flex flex-col">
              <div className="text-[11px] font-mono text-slate-500">{role.level}</div>
              <h3 className="mt-1 text-sm font-semibold text-slate-900">{role.name_uz}</h3>
              <div className="text-xs text-slate-500 mt-0.5">{role.devices}</div>
              <ul className="mt-3 pt-3 border-t border-[#E2E6EC] space-y-1.5 text-xs text-slate-700 list-disc list-inside">
                {role.permissions.map((perm) => (
                  <li key={perm}>{perm}</li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      )}

      {subTab === 'schema' && (
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {spec.database_schema_erd.tables.map((table) => (
            <div key={table.table_name} className="bg-white border border-[#E2E6EC]">
              <div className="px-4 py-3 border-b border-[#E2E6EC]">
                <div className="font-mono text-xs font-semibold text-[#0F2942]">
                  {table.table_name}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">{table.description}</div>
              </div>
              <div className="divide-y divide-[#E2E6EC] text-[11px]">
                {table.columns.map((col) => (
                  <div key={col.name} className="px-4 py-1.5 flex items-center justify-between gap-2">
                    <span className="font-mono text-slate-900">{col.name}</span>
                    <span className="font-mono text-slate-500 truncate">{col.type}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </section>
      )}

      {subTab === 'roadmap' && (
        <section className="bg-white border border-[#E2E6EC] divide-y divide-[#E2E6EC]">
          {spec.implementation_roadmap.map((phase) => (
            <div key={phase.phase_num} className="p-5 grid grid-cols-1 md:grid-cols-12 gap-4">
              <div className="md:col-span-4">
                <div className="text-xs font-mono text-slate-500">
                  {phase.duration_weeks} {t('ҳафта', 'weeks', lang)}
                </div>
                <h3 className="mt-1 text-sm font-semibold text-slate-900">{phase.name_uz}</h3>
              </div>
              <ul className="md:col-span-8 space-y-1.5 text-xs text-slate-700 list-disc list-inside">
                {phase.deliverables.map((d) => (
                  <li key={d}>{d}</li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}

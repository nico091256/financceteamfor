import { AlertTriangle, CheckCircle2, Clock, ShieldAlert, XCircle } from 'lucide-react';
import type { Lang } from '../types/erp';
import { labelStatus } from '../utils/i18n';

interface StatusTextProps {
  status: string;
  lang: Lang;
  customLabel?: string;
}

export function StatusText({ status, lang, customLabel }: StatusTextProps) {
  const label = customLabel ?? labelStatus(status, lang);

  if (
    status === 'HR_APPROVED' ||
    status === 'APPROVED' ||
    status === 'DELIVERED' ||
    status === 'COMPLETED' ||
    status === 'DISPATCHED' ||
    status === 'SIGNED' ||
    status === 'DEPUTY_VERIFIED' ||
    status === 'LOW' ||
    status === 'ACTIVE'
  ) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 whitespace-nowrap">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        {label}
      </span>
    );
  }

  if (
    status === 'ANOMALY_FLAGGED' ||
    status === 'LIMIT_EXCEEDED' ||
    status === 'CONFLICT' ||
    status === 'CRITICAL' ||
    status === 'REJECTED' ||
    status === 'HIGH'
  ) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 whitespace-nowrap">
        {status === 'REJECTED' ? (
          <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        ) : (
          <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        )}
        {label}
      </span>
    );
  }

  if (status === 'MEDIUM' || status === 'WARNING' || status === 'COMPLETING') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 whitespace-nowrap">
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        {label}
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 whitespace-nowrap">
      <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      {label}
    </span>
  );
}

import React from 'react';
import { CustomerCreditScoreResult, ScoreBand } from '../../utils/customerCredit';

export function getScoreBandPalette(band: ScoreBand) {
  switch (band) {
    case 'excelente':
      return {
        stroke: '#16A34A',
        text: 'text-emerald-700',
        softBg: 'bg-emerald-50',
        border: 'border-emerald-200',
        bar: 'bg-emerald-600',
      };
    case 'bom':
      return {
        stroke: '#2563EB',
        text: 'text-blue-700',
        softBg: 'bg-blue-50',
        border: 'border-blue-200',
        bar: 'bg-blue-600',
      };
    case 'regular':
      return {
        stroke: '#D97706',
        text: 'text-amber-700',
        softBg: 'bg-amber-50',
        border: 'border-amber-200',
        bar: 'bg-amber-500',
      };
    case 'bloqueado':
      return {
        stroke: '#475569',
        text: 'text-slate-800',
        softBg: 'bg-slate-100',
        border: 'border-slate-300',
        bar: 'bg-slate-700',
      };
    default:
      return {
        stroke: '#DC2626',
        text: 'text-red-700',
        softBg: 'bg-red-50',
        border: 'border-red-200',
        bar: 'bg-red-600',
      };
  }
}

export const CustomerScoreInline: React.FC<{
  result: CustomerCreditScoreResult;
  compact?: boolean;
}> = ({ result, compact = false }) => {
  const palette = getScoreBandPalette(result.band);
  const pct = Math.max(4, Math.min(100, Math.round((result.score / 1000) * 100)));

  return (
    <div className={compact ? 'min-w-[110px]' : 'min-w-[140px]'}>
      <div className="flex items-baseline justify-between gap-2 mb-1">
        <span className={`text-sm font-bold tabular-nums ${palette.text}`}>
          {result.score}
          <span className="text-[11px] font-medium text-slate-400">/1000</span>
        </span>
        <span className={`text-[11px] font-semibold truncate ${palette.text}`}>
          {result.label}
        </span>
      </div>
      <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-300 ${palette.bar}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
};

export const CustomerScoreGauge: React.FC<{
  result: CustomerCreditScoreResult;
}> = ({ result }) => {
  const palette = getScoreBandPalette(result.band);
  const ratio = Math.max(0, Math.min(1, result.score / 1000));
  const radius = 82;
  const circumference = Math.PI * radius;
  const dashOffset = circumference * (1 - ratio);

  return (
    <div className="flex flex-col items-center">
      <div className="relative w-[210px] h-[126px] flex items-end justify-center">
        <svg viewBox="0 0 200 118" className="w-full h-full overflow-visible" aria-label={`Score ${result.score} de 1000`}>
          {/* Segmentos de referencia na trilha */}
          <path
            d="M 18 102 A 82 82 0 0 1 182 102"
            fill="none"
            stroke="#E2E8F0"
            strokeWidth="14"
            strokeLinecap="round"
          />
          <path
            d="M 18 102 A 82 82 0 0 1 182 102"
            fill="none"
            stroke={palette.stroke}
            strokeWidth="14"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            className="transition-all duration-500"
          />
        </svg>

        <div className="absolute bottom-1 inset-x-0 text-center">
          <div className={`text-4xl font-bold tracking-tight tabular-nums leading-none ${palette.text}`}>
            {result.score}
          </div>
          <div className="text-[11px] font-medium text-slate-400 mt-1 tabular-nums">
            de 1000 pontos
          </div>
        </div>
      </div>

      <div className="mt-3 text-center">
        <p className={`text-sm font-semibold ${palette.text}`}>
          {result.label} <span className="text-slate-300 mx-1">·</span> <span className="text-slate-600 font-medium">{result.riskLabel}</span>
        </p>
        <div className="flex items-center justify-center gap-3 mt-2 text-[11px] text-slate-400 tabular-nums">
          <span>0–399 Restrito</span>
          <span>400–599 Regular</span>
          <span>600–799 Bom</span>
          <span>800+ VIP</span>
        </div>
      </div>
    </div>
  );
};

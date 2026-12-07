import React from 'react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatMoney } from '../utils/accounting';

export interface HomeTrendPoint {
  date: string;
  shortDate: string;
  fullDate: string;
  cashSales: number;
  bankTotal: number;
  totalSales: number;
}

interface Props {
  data: HomeTrendPoint[];
  currency: string;
  totalLabel: string;
  cashLabel: string;
}

const compact = (v: number) => (Math.abs(v) >= 1e6 ? `${+(v / 1e6).toFixed(1)}M` : Math.abs(v) >= 1e3 ? `${Math.round(v / 1e3)}k` : String(v));

/** Home-screen trend chart, split out so recharts is loaded after first paint. */
const HomeTrendChart: React.FC<Props> = ({ data, currency, totalLabel, cashLabel }) => (
  <ResponsiveContainer width="100%" height="100%">
    <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
      <defs>
        <linearGradient id="emeraldSalesFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="5%" stopColor="var(--c-ink)" stopOpacity={0.14} />
          <stop offset="95%" stopColor="var(--c-ink)" stopOpacity={0.01} />
        </linearGradient>
      </defs>
      <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="var(--c-line)" />
      <XAxis dataKey="shortDate" tick={{ fontSize: 11, fill: 'var(--c-faint)' }} axisLine={false} tickLine={false} />
      <YAxis tick={{ fontSize: 11, fill: 'var(--c-faint)' }} width={40} tickFormatter={compact} axisLine={false} tickLine={false} />
      <Tooltip
        contentStyle={{
          backgroundColor: '#0B253A',
          border: '1px solid #1C3A55',
          borderRadius: '10px',
          color: '#F1F5F9',
          fontSize: '12px',
        }}
        labelFormatter={(_label, payload) => {
          const row = payload?.[0]?.payload as { fullDate?: string } | undefined;
          return row?.fullDate || String(_label ?? '');
        }}
        formatter={(val) => `${formatMoney(Number(val ?? 0))} ${currency}`}
      />
      <Area
        type="monotone"
        dataKey="totalSales"
        name={totalLabel}
        stroke="var(--c-ink)"
        strokeWidth={2.25}
        fill="url(#emeraldSalesFill)"
        dot={{ r: 2.5, fill: 'var(--c-ink)' }}
      />
      <Area
        type="monotone"
        dataKey="cashSales"
        name={cashLabel}
        stroke="var(--c-brand)"
        strokeWidth={1.75}
        strokeDasharray="4 3"
        fill="transparent"
      />
    </AreaChart>
  </ResponsiveContainer>
);

export default HomeTrendChart;

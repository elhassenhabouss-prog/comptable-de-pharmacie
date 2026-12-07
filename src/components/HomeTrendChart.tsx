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

/** Home-screen trend chart, split out so recharts is loaded after first paint. */
const HomeTrendChart: React.FC<Props> = ({ data, currency, totalLabel, cashLabel }) => (
  <ResponsiveContainer width="100%" height="100%">
    <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
      <defs>
        <linearGradient id="emeraldSalesFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="5%" stopColor="#D8962C" stopOpacity={0.28} />
          <stop offset="95%" stopColor="#D8962C" stopOpacity={0.02} />
        </linearGradient>
      </defs>
      <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="#9B988F" opacity={0.2} />
      <XAxis dataKey="shortDate" tick={{ fontSize: 10, fill: '#9B988F' }} axisLine={false} tickLine={false} />
      <YAxis tick={{ fontSize: 10, fill: '#9B988F' }} width={48} axisLine={false} tickLine={false} />
      <Tooltip
        contentStyle={{
          backgroundColor: '#16181B',
          border: '1px solid #2A2B28',
          borderRadius: '12px',
          color: '#F3F0E9',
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
        stroke="#D8962C"
        strokeWidth={2.25}
        fill="url(#emeraldSalesFill)"
        dot={{ r: 3, fill: '#D8962C' }}
      />
      <Area
        type="monotone"
        dataKey="cashSales"
        name={cashLabel}
        stroke="#1E8A63"
        strokeWidth={1.75}
        strokeDasharray="4 3"
        fill="transparent"
      />
    </AreaChart>
  </ResponsiveContainer>
);

export default HomeTrendChart;

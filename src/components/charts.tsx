'use client'
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

const rupee = (v: number) => '₹' + Math.round(v).toLocaleString('en-IN')
const tip = { contentStyle: { borderRadius: 12, border: '1px solid #e7e3da', fontSize: 13, boxShadow: '0 8px 24px -12px rgb(28 35 33 / .2)' } }

export function Donut({ data, centre, sub }: { data: { name: string; value: number; color: string }[]; centre: string; sub: string }) {
  const shown = data.filter((d) => d.value > 0)
  return (
    <div className="relative h-44 w-44 shrink-0" role="img" aria-label={`${sub}: ${data.map((d) => `${d.name} ${d.value}`).join(', ')}`}>
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie data={shown.length ? shown : [{ name: 'None', value: 1, color: '#efece4' }]} dataKey="value" innerRadius={58} outerRadius={82} paddingAngle={shown.length > 1 ? 2 : 0} stroke="none" startAngle={90} endAngle={-270} isAnimationActive={false}>
            {(shown.length ? shown : [{ color: '#efece4' }]).map((d, i) => <Cell key={i} fill={d.color} />)}
          </Pie>
          {shown.length > 0 && <Tooltip {...tip} />}
        </PieChart>
      </ResponsiveContainer>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <span className="num font-display text-3xl leading-none">{centre}</span><span className="mt-1 text-xs text-muted">{sub}</span>
      </div>
    </div>
  )
}

/** Horizontal bars in rupees; `b` is optional for a plan-vs-current comparison. */
export function MoneyBars({ data, aLabel, bLabel, height }: { data: { name: string; a: number; b?: number }[]; aLabel: string; bLabel?: string; height?: number }) {
  return (
    <div style={{ height: height ?? Math.max(160, data.length * (bLabel ? 46 : 34) + 30) }} role="img" aria-label={`${aLabel}${bLabel ? ' and ' + bLabel : ''} by category: ${data.map((d) => `${d.name} ${rupee(d.a)}`).join(', ')}`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ left: 0, right: 16, top: 4, bottom: 0 }} barGap={3}>
          <CartesianGrid horizontal={false} stroke="#efece4" />
          <XAxis type="number" tickFormatter={(v) => (v >= 1000 ? `₹${Math.round(v / 1000)}k` : `₹${v}`)} tick={{ fontSize: 11, fill: '#66716c' }} axisLine={false} tickLine={false} />
          <YAxis type="category" dataKey="name" width={118} tick={{ fontSize: 12, fill: '#1c2321' }} axisLine={false} tickLine={false} />
          <Tooltip {...tip} formatter={(v) => rupee(Number(v))} cursor={{ fill: '#f6f4ef' }} />
          <Bar dataKey="a" name={aLabel} fill="var(--accent)" radius={[0, 6, 6, 0]} barSize={bLabel ? 12 : 16} isAnimationActive={false} />
          {bLabel && <Bar dataKey="b" name={bLabel} fill="var(--hill-a)" radius={[0, 6, 6, 0]} barSize={12} isAnimationActive={false} />}
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  XAxis,
  YAxis,
} from "recharts";
import { sliceColour } from "@/lib/admin/budgetSlices";
import { YEAR_BARS_TEXTS, type YearBars } from "@/lib/admin/spendingFigures";

export default function YearlySpendingBars(props: { bars: YearBars }): React.JSX.Element {
  const { bars } = props;
  const data = bars.months.map((month) => {
    const row: Record<string, string | number> = { tick: month.name.slice(0, 3) };
    for (const source of bars.sources) row[source.key] = 0;
    for (const segment of month.segments) row[segment.key] = segment.cents;
    return row;
  });
  return (
    <div
      role="img"
      aria-label={YEAR_BARS_TEXTS.chartLabel}
      style={{ width: "100%", minWidth: 0, height: 280 }}
    >
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} accessibilityLayer={false}>
          <CartesianGrid stroke="var(--border)" vertical={false} />
          <XAxis dataKey="tick" stroke="var(--foreground)" tick={{ fill: "var(--foreground)" }} />
          <YAxis
            stroke="var(--foreground)"
            tick={{ fill: "var(--foreground)" }}
            tickFormatter={(value: number) => String(Math.round(value / 100))}
          />
          {bars.sources.map((source) => (
            <Bar
              key={source.key}
              dataKey={source.key}
              stackId="spending"
              fill={sliceColour(source)}
              isAnimationActive={false}
            />
          ))}
          {bars.incomeCents !== null && (
            <ReferenceLine
              y={bars.incomeCents}
              stroke="var(--foreground)"
              strokeDasharray="6 4"
              ifOverflow="extendDomain"
            />
          )}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

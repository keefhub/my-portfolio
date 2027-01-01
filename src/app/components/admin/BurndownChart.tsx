"use client";

import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { BURNDOWN_CHART_LABEL, readoutText, type Burndown, type BurndownDay } from "@/lib/admin/taskBurndown";

function Readout(props: { active?: boolean; payload?: ReadonlyArray<{ payload?: unknown }> }): React.JSX.Element | null {
  const { active, payload } = props;
  if (!active || payload === undefined || payload.length === 0) return null;
  return (
    <p
      style={{
        margin: 0,
        padding: "4px 8px",
        color: "var(--foreground)",
        background: "var(--surface)",
        border: "1px solid var(--border-strong)",
      }}
    >
      {readoutText(payload[0].payload as BurndownDay)}
    </p>
  );
}

export default function BurndownChart(props: { burndown: Burndown }): React.JSX.Element {
  const { burndown } = props;
  return (
    <div role="group" aria-label={BURNDOWN_CHART_LABEL} style={{ width: "100%", minWidth: 0, height: 260 }}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={burndown.days} margin={{ top: 8, right: 12, bottom: 4, left: 0 }} accessibilityLayer>
          <CartesianGrid stroke="var(--border)" />
          <XAxis dataKey="label" stroke="var(--border-strong)" tick={{ fill: "var(--foreground)" }} />
          <YAxis
            allowDecimals={false}
            domain={[0, Math.max(burndown.total, 1)]}
            stroke="var(--border-strong)"
            tick={{ fill: "var(--foreground)" }}
            width={40}
          />
          <Tooltip isAnimationActive={false} cursor={{ stroke: "var(--border-strong)" }} content={Readout} />
          <Line
            dataKey="ideal"
            type="linear"
            stroke="var(--muted)"
            strokeWidth={2}
            strokeDasharray="6 4"
            dot={false}
            activeDot={false}
            isAnimationActive={false}
          />
          <Line
            dataKey="left"
            type="linear"
            stroke="var(--foreground)"
            strokeWidth={3}
            dot={{ r: 4, fill: "var(--accent-primary)", stroke: "var(--accent-primary)" }}
            activeDot={{ r: 6 }}
            connectNulls={false}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

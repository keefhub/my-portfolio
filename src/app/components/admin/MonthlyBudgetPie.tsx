"use client";

import { Cell, Pie, PieChart, ResponsiveContainer } from "recharts";
import { sliceColour } from "@/lib/admin/budgetSlices";
import { MONTH_PIE_TEXTS, type PieSlice } from "@/lib/admin/spendingFigures";

export default function MonthlyBudgetPie(props: { slices: PieSlice[] }): React.JSX.Element {
  return (
    <div
      role="img"
      aria-label={MONTH_PIE_TEXTS.pieLabel}
      style={{ width: "100%", minWidth: 0, height: 240 }}
    >
      <ResponsiveContainer width="100%" height="100%">
        <PieChart accessibilityLayer={false}>
          <Pie
            data={props.slices}
            dataKey="cents"
            nameKey="name"
            outerRadius="80%"
            paddingAngle={0}
            isAnimationActive={false}
            stroke="var(--surface)"
          >
            {props.slices.map((slice) => (
              <Cell key={slice.id ?? slice.kind} fill={sliceColour(slice)} />
            ))}
          </Pie>
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}

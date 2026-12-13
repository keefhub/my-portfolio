"use client";

import { Cell, Pie, PieChart, ResponsiveContainer } from "recharts";
import { BUDGET_TEXTS, sliceColour, type PieSlice } from "@/lib/admin/subscriptionBudget";

export default function SubscriptionPie(props: { slices: PieSlice[] }): React.JSX.Element {
  return (
    <div
      role="img"
      aria-label={BUDGET_TEXTS.pieLabel}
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
            {props.slices.map((slice, index) => (
              <Cell key={slice.id ?? slice.kind} fill={sliceColour(slice, index)} />
            ))}
          </Pie>
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}

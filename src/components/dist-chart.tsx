"use client";
import { Bar, BarChart, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export default function DistChart({ data }: { data: { name: string; value: number }[] }) {
  return (
    <ResponsiveContainer width="100%" height={Math.max(120, data.length * 44)}>
      <BarChart data={data} layout="vertical" margin={{ left: 8, right: 40 }}>
        <XAxis type="number" hide />
        <YAxis type="category" dataKey="name" width={170} tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: "#5B3927" }} />
        <Tooltip cursor={{ fill: "#E8DCCB" }} />
        <Bar dataKey="value" name="Shipments" fill="#75866A" radius={[0, 4, 4, 0]} barSize={18} isAnimationActive={false}>
          <LabelList dataKey="value" position="right" style={{ fontSize: 12, fill: "#382419" }} />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

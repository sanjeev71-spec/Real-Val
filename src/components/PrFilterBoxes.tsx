"use client";
import { useState } from "react";
import { choose, listFor, startChoice, type PrPair } from "@/lib/prChoices";

export function PrFilterBoxes({ pairs, project, builder }: { pairs: PrPair[]; project: string; builder: string }) {
  const [c, setC] = useState(() => startChoice(pairs, project, builder));
  const box = (side: "project" | "builder", label: string) => (
    <div>
      <label className="label" htmlFor={side}>{label}</label>
      <select id={side} name={side} className="input" value={c[side]} onChange={(e) => setC(choose(pairs, c, side, e.target.value))}>
        <option value="">All</option>{listFor(pairs, c, side).map((x) => <option key={x}>{x}</option>)}
      </select>
    </div>
  );
  return <>{box("project", "Project")}{box("builder", "Builder")}</>;
}

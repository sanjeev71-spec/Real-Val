"use client";
import { useState } from "react";

/**
 * Tick boxes for the Exp Modes of the Account summary, inside its GET form. All are ticked to start with, and then
 * nothing is sent; otherwise each ticked mode goes as ?mode=. With none ticked the report cannot be shown.
 */
export function ModePicker({ modes, chosen }: { modes: string[]; chosen: string[] }) {
  const [ticked, setTicked] = useState(() => new Set(chosen.length ? modes.filter((m) => chosen.some((c) => c.toLowerCase() === m.toLowerCase())) : modes));
  const toggle = (m: string) => setTicked((old) => { const next = new Set(old); if (!next.delete(m)) next.add(m); return next; });
  const all = ticked.size === modes.length;
  return (
    <fieldset className="basis-full space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="label !mb-0">Modes ({all ? "all" : `${ticked.size} of ${modes.length}`})</span>
        <button type="button" className="btn h-7 px-2" onClick={() => setTicked(new Set(modes))}>Select all</button>
        <button type="button" className="btn h-7 px-2" onClick={() => setTicked(new Set())}>Deselect all</button>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {modes.map((m) => (
          <label key={m} className="flex cursor-pointer items-center gap-1.5 whitespace-nowrap text-sm">
            <input type="checkbox" checked={ticked.has(m)} onChange={() => toggle(m)} />{m}
          </label>
        ))}
      </div>
      {!all && modes.filter((m) => ticked.has(m)).map((m) => <input key={m} type="hidden" name="mode" value={m} />)}
      <button className="btn btn-primary" disabled={ticked.size === 0}>Show</button>
      {ticked.size === 0 && <span className="ml-3 text-sm text-red-700">Tick at least one mode.</span>}
    </fieldset>
  );
}

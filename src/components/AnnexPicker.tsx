"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { PopupArea } from "@/components/PopupArea";

export interface AnnexPickRow { id: string; date: string; status: string; director: string; builder: string; project: string; client: string; unit: string }

const KEY = "annex-excel-ticked";
const CLUB_KEY = "annex-excel-club";

/** The searched bookings with a tick box each (none ticked at first), and a Club box. Ticks are kept while searching and paging. */
export function AnnexPicker({ rows }: { rows: AnnexPickRow[] }) {
  const [ticked, setTicked] = useState<string[]>([]);
  const [club, setClub] = useState<string[]>([]);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    try {
      setTicked(JSON.parse(sessionStorage.getItem(KEY) ?? "[]"));
      setClub(JSON.parse(sessionStorage.getItem(CLUB_KEY) ?? "[]"));
    } catch { /* start with nothing ticked */ }
    setReady(true);
  }, []);
  useEffect(() => {
    if (ready) try {
      sessionStorage.setItem(KEY, JSON.stringify(ticked));
      sessionStorage.setItem(CLUB_KEY, JSON.stringify(club));
    } catch { /* ticks last for this page only */ }
  }, [ticked, club, ready]);

  const set = new Set(ticked);
  const clubbed = new Set(club);
  const toggle = (ids: string[], on: boolean) => {
    setTicked((t) => (on ? [...t, ...ids.filter((id) => !t.includes(id))] : t.filter((id) => !ids.includes(id))));
    if (!on) setClub((c) => c.filter((id) => !ids.includes(id))); // an unticked booking leaves the club too
  };
  const toggleClub = (id: string, on: boolean) => {
    if (on) toggle([id], true); // clubbing a booking also ticks it
    setClub((c) => (on ? [...c.filter((x) => x !== id), id] : c.filter((x) => x !== id)));
  };
  const allShown = rows.length > 0 && rows.every((r) => set.has(r.id));
  const oneInClub = club.length === 1;

  return (
    <div className="space-y-3">
      <form method="post" action="/api/export/annex" className="card space-y-2">
        <input type="hidden" name="ids" value={ticked.join(",")} />
        <input type="hidden" name="club" value={club.join(",")} />
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm font-semibold">{ticked.length} ticked{club.length > 0 && `, ${club.length} clubbed`}</span>
          <button className="btn btn-primary" name="output" value="sheets" disabled={!ticked.length || oneInClub}>Download one file (a sheet each)</button>
          <button className="btn btn-primary" name="output" value="files" disabled={!ticked.length || oneInClub} title="More than one file comes as a single zip">Download separate files (one each)</button>
          {ticked.length > 1 && <button type="button" className="btn" onClick={() => setClub(club.length === ticked.length ? [] : ticked)}>{club.length === ticked.length ? "Unclub all" : "Club all ticked"}</button>}
          {ticked.length > 0 && <button type="button" className="btn" onClick={() => { setTicked([]); setClub([]); }}>Clear ticks</button>}
        </div>
        {oneInClub && <p className="text-xs text-amber-800">Only one booking is marked Club. Mark at least one more, or remove the mark.</p>}
        {ticked.length > 0 && (
          <div className="flex flex-wrap gap-1.5 text-xs">
            {ticked.map((id) => (
              <button key={id} type="button" className={`rounded-full px-2.5 py-1 ${clubbed.has(id) ? "bg-amber-100" : "bg-slate-100"}`} title="Untick" onClick={() => toggle([id], false)}>{id}{clubbed.has(id) ? " (club)" : ""} ×</button>
            ))}
          </div>
        )}
      </form>

      {/* a BkgID opens in a pop-up window; ticks stay, and a download made after saving there has the new figures */}
      <PopupArea>
      <div className="tablewrap">
        <table className="table">
          <thead>
            <tr>
              <th><input type="checkbox" aria-label="Tick all shown" checked={allShown} onChange={(e) => toggle(rows.map((r) => r.id), e.target.checked)} /></th>
              <th title="Bookings marked Club are added into one column">Club</th>
              <th>BkgID</th><th>Date</th><th>Status</th><th>Director</th><th>Builder</th><th>Project</th><th>Client</th><th>Unit</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className={set.has(r.id) ? "bg-sky-50" : ""}>
                <td><input type="checkbox" aria-label={`Tick ${r.id}`} checked={set.has(r.id)} onChange={(e) => toggle([r.id], e.target.checked)} /></td>
                <td><input type="checkbox" aria-label={`Club ${r.id}`} checked={clubbed.has(r.id)} onChange={(e) => toggleClub(r.id, e.target.checked)} /></td>
                <td><Link className="link" href={`/bookings/${encodeURIComponent(r.id)}`}>{r.id}</Link></td>
                <td>{r.date}</td>
                <td>{r.status || "—"}</td>
                <td><span className="cell-trunc" title={r.director}>{r.director}</span></td>
                <td><span className="cell-trunc" title={r.builder}>{r.builder}</span></td>
                <td><span className="cell-trunc" title={r.project}>{r.project}</span></td>
                <td><span className="cell-trunc" title={r.client}>{r.client}</span></td>
                <td>{r.unit}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={10} className="py-6 text-center text-[var(--muted)]">No bookings match.</td></tr>}
          </tbody>
        </table>
      </div>
      </PopupArea>
    </div>
  );
}

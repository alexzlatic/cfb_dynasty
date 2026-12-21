import { useState } from "react";
import { useLeague } from "../App.tsx";
import { api, type Settings } from "../api.ts";

type PcsaMode = "enacted" | "start" | "off";
/** Older leagues stored the Act as true ("start") or false ("off"). */
const pcsaMode = (v: Settings["pcsa"] | undefined): PcsaMode => (v === true ? "start" : v === false || v == null ? "off" : v);

export const REALIGN: Record<Settings["realignment"], string> = {
  market: "Market (TV deals, invitations and folds)", promotion: "Promotion and relegation", fixed: "Fixed (conferences never change on their own)",
};
const FIELDS: Record<number, number[]> = { 2: [0], 4: [0], 8: [0], 12: [4, 0], 16: [0], 24: [8] };

export function SettingsScreen() {
  const { id, state } = useLeague();
  const [s, setS] = useState<Settings>(state.settings);
  const [msg, setMsg] = useState<string | null>(null);
  const p = s.playoff;
  const setP = (patch: Partial<Settings["playoff"]>) => {
    const next = { ...p, ...patch };
    if (next.format === "playoff" && !FIELDS[next.teams]?.includes(next.byes)) next.byes = FIELDS[next.teams]?.[0] ?? 0;
    if (next.auto_bids > next.teams) next.auto_bids = next.teams;
    setS({ ...s, playoff: next });
  };
  const save = async () => {
    try { await api.act(id, "update_settings", s); setMsg("Saved."); } catch (e) { setMsg((e as Error).message); }
  };
  return (
    <div className="narrowish settings">
      <h2>League settings</h2>
      <section className="panel">
        <h3>Postseason</h3>
        <label>Format <select value={p.format} onChange={(e) => setP({ format: e.target.value as never })}>
          <option value="playoff">Playoff</option><option value="bcs">BCS title game</option><option value="bowls">Bowls only (AP champion)</option>
        </select></label>
        {p.format === "playoff" && <>
          <label>Teams <select value={p.teams} onChange={(e) => setP({ teams: Number(e.target.value) })}>{Object.keys(FIELDS).map((n) => <option key={n}>{n}</option>)}</select></label>
          <label>First-round byes <select value={p.byes} onChange={(e) => setP({ byes: Number(e.target.value) })}>{FIELDS[p.teams].map((n) => <option key={n}>{n}</option>)}</select></label>
          <label>Automatic bids for conference champions <input type="number" min={0} max={p.teams} value={p.auto_bids} onChange={(e) => setP({ auto_bids: Number(e.target.value) })} /></label>
          <label className="check"><input type="checkbox" checked={p.campus_first_round} onChange={(e) => setP({ campus_first_round: e.target.checked })} /> Early rounds on campus</label>
        </>}
        {p.format === "bowls" && <p className="muted">Bowl games are simulated from M1. Until then the season ends with the final AP poll.</p>}
        <label className="check"><input type="checkbox" checked={s.conf_title_games} onChange={(e) => setS({ ...s, conf_title_games: e.target.checked })} /> Conference championship games</label>
        <p className="muted small">Postseason changes take effect this season until selection day, and next season after that.</p>
      </section>
      <section className="panel">
        <h3>Polls</h3>
        <label>Voter bias (brand, homer, recency, unbeaten) <input type="range" min={0} max={2} step={0.1} value={s.poll_bias} onChange={(e) => setS({ ...s, poll_bias: Number(e.target.value) })} /> {s.poll_bias.toFixed(1)}×</label>
        <label>Ballot noise <input type="range" min={0} max={2} step={0.1} value={s.poll_noise} onChange={(e) => setS({ ...s, poll_noise: Number(e.target.value) })} /> {s.poll_noise.toFixed(1)}×</label>
      </section>
      <section className="panel">
        <h3>Games</h3>
        <label>Home-field points assumed by polls and power ratings <input type="number" step={0.5} value={s.home_field_points} onChange={(e) => setS({ ...s, home_field_points: Number(e.target.value) })} /></label>
        <label>Injuries <select value={s.injuries ?? 1} onChange={(e) => setS({ ...s, injuries: Number(e.target.value) })}>
          <option value={0}>Off</option><option value={0.5}>Fewer</option><option value={1}>Realistic</option><option value={1.5}>More</option>
        </select></label>
        <label>Keep play-by-play for <select value={s.keep_pbp} onChange={(e) => setS({ ...s, keep_pbp: e.target.value as never })}>
          <option value="mine">My games</option><option value="mine_and_ranked">My games, ranked matchups and the postseason</option><option value="all">Every game</option>
        </select></label>
      </section>
      <section className="panel">
        <h3>College sports rules</h3>
        <label>Protect College Sports Act <select value={pcsaMode(s.pcsa)} onChange={(e) => setS({ ...s, pcsa: e.target.value as PcsaMode })}>
          <option value="enacted">As enacted (in force January 2027)</option><option value="start">In force from the start</option><option value="off">Off (House settlement rules only)</option>
        </select></label>
        {pcsaMode(s.pcsa) !== "off" && <label className="check"><input type="checkbox" checked={s.collective_cap ?? true} onChange={(e) => setS({ ...s, collective_cap: e.target.checked })} /> Collective money counts toward the cap {pcsaMode(s.pcsa) === "enacted" ? "(from the 2028 season)" : ""}</label>}
        <p className="muted small">Congress passed the Act in December 2026 and it takes effect once it's signed. Players get one free transfer (a second costs a season of eligibility,
          unless his head coach left or he's a graduate transfer) and five seasons in five years, so fourth-year players mostly stay for a fifth. The fair-market-value review stops more lopsided NIL deals.
          From January 2028 each school may pay up to $22.5M a year above the revenue-share cap to players who have completed a season there, and
          deals with boosters and collectives count toward the cap, so a roster's whole budget is capped at football's share of the cap and the retention fund. A head coach hired away
          during the season can't work for his new school until his old team's season is over, buyouts in new coaching contracts at power schools are capped at a year's base salary,
          and conferences can have at most 22 schools. Changing this re-signs every roster, so it can only change before the season's first game.</p>
      </section>
      <section className="panel">
        <h3>Conferences</h3>
        <p className="small">Realignment: <strong>{REALIGN[s.realignment ?? "market"]}</strong> <span className="muted">(set when the league started)</span></p>
        <label className="check"><input type="checkbox" checked={!!s.commissioner} onChange={(e) => setS({ ...s, commissioner: e.target.checked })} /> Commissioner mode</label>
        <p className="muted small">Lets you rewrite the conferences (League &gt; Conferences) in the offseason, before a season's first game. Conferences you change get new conference schedules.</p>
      </section>
      <button className="primary" onClick={save}>Save settings</button> {msg && <span className="muted">{msg}</span>}
    </div>
  );
}

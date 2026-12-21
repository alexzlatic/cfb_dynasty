import { useEffect, useState } from "react";
import { useData, useLeague } from "../App.tsx";
import { api, type ConferenceDef, type ConferenceSetup, type ConferencesView, type PitchView, type Team, type TieIns } from "../api.ts";
import { Logo, TeamName, money } from "../util.tsx";

const IND = "FBS Independents";
const TIERS: Record<ConferenceDef["tier"], string> = { power: "Power", group: "Group of Six", independent: "Independents" };
const tierOrder = (c: ConferenceDef) => (c.tier === "power" ? 0 : c.tier === "group" ? 1 : 2);
const avgPrestige = (c: ConferenceDef, byId: Map<number, Team>) => c.members.reduce((s, id) => s + (byId.get(id)?.prestige ?? 0), 0) / Math.max(1, c.members.length);
export const sortConfs = (cs: ConferenceDef[], byId: Map<number, Team>) => [...cs].sort((a, b) => tierOrder(a) - tierOrder(b) || avgPrestige(b, byId) - avgPrestige(a, byId));

/** Moves a team to a conference: out of its old one (whose divisions, now uneven, go away) and into the new one. */
function moveTeam(setup: ConferenceSetup, team: number, to: string): ConferenceSetup {
  const conferences = setup.conferences.map((c) => {
    const had = c.members.includes(team);
    if (c.name === to && !had) return { ...c, members: [...c.members, team], divisions: null };
    if (c.name !== to && had) {
      const members = c.members.filter((x) => x !== team);
      return { ...c, members, divisions: null, conf_games: Math.min(c.conf_games, Math.max(0, members.length - 1)) };
    }
    return c;
  });
  return { ...setup, conferences };
}

function renameIn(t: TieIns, from: string, to: string | null): TieIns {
  const swap = (xs: string[]) => xs.flatMap((n) => (n === from ? (to ? [to] : []) : [n]));
  return Object.fromEntries(Object.entries(t).map(([b, [x, y]]) => [b, [swap(x), swap(y)]])) as TieIns;
}

/**
 * The new-league conference editor: drag schools between conferences (or use each school's menu), add,
 * rename and remove conferences, and set each one's rules and its bowls.
 */
export function ConferenceEditor({ teams, value, onChange, bowls, cap }: {
  teams: Team[]; value: ConferenceSetup; onChange: (v: ConferenceSetup) => void;
  bowls: { name: string; ny6: boolean }[]; cap: number;
}) {
  const byId = new Map(teams.map((t) => [t.id, t]));
  const [drag, setDrag] = useState<number | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const tie = value.tie_ins ?? {};
  const set = (name: string, patch: Partial<ConferenceDef>) => onChange({ ...value, conferences: value.conferences.map((c) => (c.name === name ? { ...c, ...patch } : c)) });
  const rename = (from: string, to: string) => {
    if (!to.trim() || value.conferences.some((c) => c.name === to)) return;
    onChange({ conferences: value.conferences.map((c) => (c.name === from ? { ...c, name: to } : c)), tie_ins: renameIn(tie, from, to) });
  };
  const remove = (name: string) => {
    const c = value.conferences.find((x) => x.name === name)!;
    let next: ConferenceSetup = { ...value };
    for (const id of c.members) next = moveTeam(next, id, IND);
    onChange({ conferences: next.conferences.filter((x) => x.name !== name), tie_ins: renameIn(tie, name, null) });
  };
  const add = () => {
    const name = newName.trim();
    if (!name || value.conferences.some((c) => c.name === name)) return;
    onChange({ ...value, conferences: [...value.conferences, { name, tier: "group", members: [], divisions: null, title_game: true, conf_games: 8, cfp_bids: 0 }] });
    setNewName("");
  };
  const names = value.conferences.filter((c) => c.tier !== "independent").map((c) => c.name);
  const problems = value.conferences.filter((c) => c.tier !== "independent" && (c.members.length < 4 || c.members.length > cap))
    .map((c) => (c.members.length < 4 ? `${c.name} needs at least 4 schools` : `${c.name} is over the Protect College Sports Act's ${cap}-school cap (fine with the Act off)`));
  const bids = value.conferences.reduce((s, c) => s + c.cfp_bids, 0);
  return (
    <div className="confedit">
      <p className="muted small">Drag schools between conferences. A conference whose schools change gets a new conference schedule; the others keep their real 2026 schedules.</p>
      <div className="row">
        <input placeholder="New conference name" value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
        <button onClick={add} disabled={!newName.trim()}>Add conference</button>
        {bids > 0 && <span className="muted small">{bids} playoff spots guaranteed to conferences</span>}
      </div>
      {problems.length > 0 && <ul className="warn">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
      <div className="confgrid">
        {sortConfs(value.conferences, byId).map((c) => (
          <section key={c.name} className={"panel confcard" + (over === c.name ? " over" : "")}
            onDragOver={(e) => { e.preventDefault(); setOver(c.name); }} onDragLeave={() => setOver(null)}
            onDrop={(e) => { e.preventDefault(); setOver(null); if (drag != null) onChange(moveTeam(value, drag, c.name)); setDrag(null); }}>
            <div className="confhead">
              {c.tier === "independent" ? <h3>{c.name}</h3> : <input className="confname" defaultValue={c.name} onBlur={(e) => rename(c.name, e.target.value.trim())} />}
              <span className="muted small">{c.members.length}</span>
              {c.tier !== "independent" && <button className="small" title="Remove (its schools become independents)" onClick={() => remove(c.name)}>×</button>}
            </div>
            {c.tier !== "independent" && <div className="confrules small">
              <select value={c.tier} onChange={(e) => set(c.name, { tier: e.target.value as ConferenceDef["tier"] })}>
                <option value="power">Power</option><option value="group">Group of Six</option>
              </select>
              <label><input type="checkbox" checked={c.title_game} onChange={(e) => set(c.name, { title_game: e.target.checked })} /> Title game</label>
              <label>Conf. games <input type="number" min={0} max={Math.min(11, c.members.length - 1)} value={c.conf_games}
                onChange={(e) => set(c.name, { conf_games: Math.max(0, Math.min(11, c.members.length - 1, Number(e.target.value) || 0)) })} /></label>
              <label title="Playoff spots kept for this conference's best teams in the committee's ranking">Playoff spots <input type="number" min={0} max={12} value={c.cfp_bids}
                onChange={(e) => set(c.name, { cfp_bids: Math.max(0, Number(e.target.value) || 0) })} /></label>
              {c.divisions && <span className="muted">Divisions: {Object.keys(c.divisions).join(" / ")}</span>}
            </div>}
            <ul className="confteams">
              {c.members.map((id) => byId.get(id)).filter((t): t is Team => !!t).sort((a, b) => a.school.localeCompare(b.school)).map((t) => (
                <li key={t.id} draggable onDragStart={() => setDrag(t.id)} onDragEnd={() => setDrag(null)}>
                  <Logo team={t} size={16} /> <span>{t.school}</span>
                  <select value={c.name} aria-label={`Move ${t.school}`} onChange={(e) => onChange(moveTeam(value, t.id, e.target.value))}>
                    {value.conferences.map((x) => <option key={x.name} value={x.name}>{x.name}</option>)}
                  </select>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <details className="tieins">
        <summary>Bowl tie-ins</summary>
        <p className="muted small">Each side of a bowl takes the best available team from its conferences; a side with none is at-large. The New Year's Six host playoff games when the playoff needs them.</p>
        <table className="grid tight"><thead><tr><th>Bowl</th><th>One side</th><th>Other side</th></tr></thead>
          <tbody>{bowls.map((b) => (
            <tr key={b.name}><td>{b.name}{b.ny6 ? <span className="tag">NY6</span> : null}</td>
              {[0, 1].map((side) => {
                const cur = tie[b.name]?.[side] ?? [];
                const put = (xs: string[]) => { const sides = [...(tie[b.name] ?? [[], []])] as [string[], string[]]; sides[side] = xs; onChange({ ...value, tie_ins: { ...tie, [b.name]: sides } }); };
                return (
                  <td key={side}>
                    {cur.length === 0 && <span className="muted small">at-large </span>}
                    {cur.map((n) => <button key={n} className="chip small" title="Remove" onClick={() => put(cur.filter((x) => x !== n))}>{n} ×</button>)}
                    <select value="" onChange={(e) => e.target.value && put([...cur, e.target.value])}>
                      <option value="">+</option>
                      {names.filter((n) => !cur.includes(n)).map((n) => <option key={n} value={n}>{n}</option>)}
                    </select>
                  </td>
                );
              })}
            </tr>
          ))}</tbody></table>
      </details>
    </div>
  );
}

const NY6 = new Set(["Rose Bowl", "Sugar Bowl", "Orange Bowl", "Cotton Bowl", "Fiesta Bowl", "Peach Bowl"]);
const REASON: Record<string, string> = { invite: "invited", collapse: "conference folded", promotion: "promoted", relegation: "relegated", commissioner: "commissioner",
  independent: "went independent", split: "conference split", breakaway: "new conference", pitch: "new conference (your pitch)" };

/**
 * Propose a conference: name it, pick the schools, and see its TV deal and each school's answer as things
 * stand. Every school answers for itself after the season (realign.ts `pitchTerms`): the raise it wants,
 * its rivals, its exit fee. Eight yeses, yours included, and it forms a season later.
 */
function PitchPanel({ data, onSent }: { data: ConferencesView; onSent: () => void }) {
  const { id, state, team } = useLeague();
  const me = state.user_team_id;
  const sent = data.pitch;
  const [open, setOpen] = useState(!!sent);
  const [name, setName] = useState(sent?.name ?? "");
  const [members, setMembers] = useState<number[]>(sent?.members ?? []);
  const [pick, setPick] = useState("");
  const [view, setView] = useState<PitchView | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!open || me == null) return;
    let live = true;
    api.pitchPreview(id, members).then((x) => live && setView(x)).catch((e) => live && setErr((e as Error).message));
    return () => { live = false; };
  }, [id, open, members.join(","), me]);
  if (me == null || data.mode !== "market") return null;
  const fbs = data.conferences.flatMap((c) => c.members).filter((m) => m !== me && !members.includes(m)).map((m) => team(m)!).filter(Boolean).sort((a, b) => a.school.localeCompare(b.school));
  const add = () => { const t = fbs.find((x) => x.school.toLowerCase() === pick.trim().toLowerCase()); if (t) { setMembers([...members, t.id]); setPick(""); } };
  const send = async (take: boolean) => {
    try { await api.act(id, "pitch_conference", { name, members: take ? [] : members }); setErr(null); onSent(); } catch (e) { setErr((e as Error).message); }
  };
  const yes = view ? view.rows.filter((r) => r.yes).length + 1 : 0;
  if (!open) return <p><button onClick={() => setOpen(true)}>Propose a new conference</button></p>;
  return (
    <section className="panel pitch">
      <h3>Propose a conference {sent && <span className="tag">sent: the {sent.name}</span>}</h3>
      <p className="small muted">Pick the schools you want with {team(me)?.school}. Each one answers for itself after the season: it wants a real raise, counts its rivals (kept or left behind) and has to pay its exit fee. With {8} yeses, yours included, the conference forms and plays a season later. The answers below are as things stand today.</p>
      <div className="row">
        <input placeholder="Conference name" value={name} onChange={(e) => setName(e.target.value)} />
        <input list="pitch-schools" placeholder="Add a school" value={pick} onChange={(e) => setPick(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
        <datalist id="pitch-schools">{fbs.map((t) => <option key={t.id} value={t.school} />)}</datalist>
        <button onClick={add} disabled={!pick.trim()}>Add</button>
      </div>
      {view && <p><b>Projected TV deal: {money(view.per)} a school a year</b> · {view.tier === "power" ? "plays as a power conference" : "Group of Six"} · {yes} of {view.rows.length + 1} would say yes{view.forms ? " (enough to form)" : ` (needs ${8})`}</p>}
      {view && view.rows.length > 0 && <table className="grid tight"><thead><tr><th>School</th><th>Now in</th><th className="num">TV now</th><th className="num">In yours</th><th className="num">Exit fee</th><th>Rivals with you</th><th>Rivals left behind</th><th>Answer</th><th></th></tr></thead>
        <tbody>{view.rows.map((r) => (
          <tr key={r.team_id}>
            <td><Logo team={team(r.team_id)} size={16} /> <TeamName team={team(r.team_id)} league={id} /></td>
            <td>{r.conference}</td><td className="num">{money(r.now)}</td><td className="num">{money(r.then)}</td><td className="num">{r.fee ? money(r.fee) : ""}</td>
            <td className="small">{r.rivals_with.join(", ")}</td><td className="small">{r.rivals_left.join(", ")}</td>
            <td className={r.yes ? "good" : "warn"}>{r.yes ? "yes" : r.why}</td>
            <td><button className="small" title="Take off the list" onClick={() => setMembers(members.filter((m) => m !== r.team_id))}>×</button></td>
          </tr>
        ))}</tbody></table>}
      <p><button className="primary" onClick={() => send(false)} disabled={!name.trim() || members.length + 1 < 8}>{sent ? "Update the pitch" : "Send the pitch"}</button>{" "}
        {sent && <button onClick={() => send(true)}>Take it back</button>}{" "}
        {!sent && <button onClick={() => setOpen(false)}>Close</button>} {err && <span className="warn">{err}</span>}</p>
    </section>
  );
}

/** League > Conferences: who is in each conference, its rules, TV deal, champion and bowls, the moves announced, and (commissioner mode) the editor. */
export function Conferences() {
  const { id, team, rank } = useLeague();
  const [v, setV] = useState(0);
  const data = useData(() => api.conferences(id), [v]);
  const [edit, setEdit] = useState<ConferenceSetup | null>(null);
  const [err, setErr] = useState<string | null>(null);
  if (!data) return <p className="muted">Loading...</p>;
  const byId = new Map(data.conferences.flatMap((c) => c.members.map((m) => [m, team(m)!] as const)).filter(([, t]) => !!t));
  const bowlsOf = (name: string) => Object.entries(data.tie_ins).filter(([, s]) => s[0].includes(name) || s[1].includes(name)).map(([b]) => b);
  const save = async () => {
    try { await api.act(id, "set_conferences", edit); setEdit(null); setErr(null); setV(v + 1); } catch (e) { setErr((e as Error).message); }
  };
  const moves = [...data.pending, ...data.history.slice(-30).reverse()];
  const offer = data.offer;
  const answer = async (accept: boolean) => {
    try { await api.act(id, "answer_invite", { accept }); setErr(null); setV(v + 1); } catch (e) { setErr((e as Error).message); }
  };
  return (
    <div>
      <p className="small muted">Realignment: {data.mode === "market" ? "market (TV deals, invitations and folds)" : data.mode === "promotion" ? "promotion and relegation" : "fixed"}
        {data.commissioner ? " · commissioner mode on" : ""}</p>
      {data.can_edit && !edit && <p><button onClick={() => setEdit({ conferences: structuredClone(data.conferences), tie_ins: structuredClone(data.tie_ins) })}>Edit conferences</button></p>}
      {edit && <>
        <p><button className="primary" onClick={save}>Save conferences</button> <button onClick={() => setEdit(null)}>Cancel</button> {err && <span className="warn">{err}</span>}</p>
        <ConferenceEditor teams={[...byId.values()]} value={edit} onChange={setEdit} bowls={Object.keys(data.tie_ins).map((name) => ({ name, ny6: NY6.has(name) }))} cap={data.pcsa ? 22 : 24} />
      </>}
      {!edit && <>
        {offer && <section className="panel offer">
          <h3>{offer.reason === "independent" ? "Going independent" : `The ${offer.to} invites ${team(offer.team_id)?.school ?? "your school"}`}</h3>
          <p>{offer.reason === "independent"
            ? `Your athletic director thinks ${team(offer.team_id)?.school} could sign its own TV deal at about ${money(offer.pay_then)} a year, against the ${offer.from}'s ${money(offer.pay_now)}. You would give up the conference's path to the playoff and its title game, and the school's standing would take a hit with the public.`
            : `The ${offer.to} pays ${money(offer.pay_then)} a school a year, against ${money(offer.pay_now)} in the ${offer.from}.`}
            {offer.fee ? ` Leaving costs ${money(offer.fee)}, paid in your last ${offer.from} season.` : ""} The move would start with the {offer.effective} season. Answer before this season ends.</p>
          <p><button className="primary" onClick={() => answer(true)}>{offer.reason === "independent" ? "Go independent" : `Join the ${offer.to}`}</button>{" "}
            <button onClick={() => answer(false)}>{`Stay in the ${offer.from}`}</button> {err && <span className="warn">{err}</span>}</p>
        </section>}
        <PitchPanel data={data} onSent={() => setV(v + 1)} />
        {data.forming.length > 0 && <section className="panel">
          <h3>New conferences</h3>
          <ul>{data.forming.map((f) => <li key={f.name}><b>{f.name}</b> starts play in {f.effective}{f.reason === "split" ? " (a split)" : f.reason === "pitch" ? " (your pitch)" : " (a breakaway)"}, at {money(f.deal.per_school)} a school a year.</li>)}</ul>
        </section>}
        {moves.length > 0 && <section className="panel">
          <h3>Realignment</h3>
          <table className="grid tight"><thead><tr><th>School</th><th>From</th><th>To</th><th className="num">Season</th><th>Why</th><th className="num">Exit fee</th></tr></thead>
            <tbody>{moves.map((m, i) => (
              <tr key={i} className={m.effective > data.year ? "upcoming" : ""}>
                <td><Logo team={team(m.team_id)} size={16} /> <TeamName team={team(m.team_id)} league={id} /></td>
                <td>{m.from}</td><td>{m.to}</td><td className="num">{m.effective > data.year ? `from ${m.effective}` : m.effective}</td>
                <td className="muted">{REASON[m.reason] ?? m.reason}</td><td className="num">{m.fee ? money(m.fee) : ""}</td>
              </tr>
            ))}</tbody></table>
        </section>}
        <div className="confgrid">
          {sortConfs(data.conferences, byId).map((c) => {
            const champ = data.champs[c.name], deal = data.deals[c.name];
            return (
              <section key={c.name} className="panel confcard">
                <h3>{c.name} <span className="muted small">{TIERS[c.tier]} · {c.members.length} schools</span></h3>
                {c.tier !== "independent" && <p className="small muted">
                  {c.conf_games} conference games{c.title_game ? ", title game" : ", no title game"}{c.divisions ? ` (${Object.keys(c.divisions).join(" and ")} divisions)` : ""}
                  {c.cfp_bids ? `, ${c.cfp_bids} guaranteed playoff spot${c.cfp_bids > 1 ? "s" : ""}` : ""}</p>}
                {deal && <p className="small">TV deal: {money(deal.per_school)} a school a year, through {deal.expires}</p>}
                {data.short[c.name] != null && <p className="small warn">Short of eight schools: it folds after {data.short[c.name] + 1} unless it rebuilds.</p>}
                {c.tier === "independent" && Object.keys(data.solo).length > 0 && <p className="small">Own TV deals: {c.members.filter((m) => data.solo[m]).map((m) => `${team(m)?.school} ${money(data.solo[m].per_school)}`).join(", ")}</p>}
                {champ != null && <p className="small">Champion: <TeamName team={team(champ)} league={id} /></p>}
                <ul className="confteams">{c.members.map((m) => team(m)).filter((t): t is Team => !!t).sort((a, b) => a.school.localeCompare(b.school)).map((t) => (
                  <li key={t.id}><Logo team={t} size={16} /> <TeamName team={t} rank={rank(t.id)} league={id} /></li>
                ))}</ul>
                {c.tier !== "independent" && <p className="small muted">Bowls: {bowlsOf(c.name).join(", ") || "at-large only"}</p>}
              </section>
            );
          })}
        </div>
      </>}
    </div>
  );
}

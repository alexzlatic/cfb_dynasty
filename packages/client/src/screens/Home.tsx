import { useState } from "react";
import { useLeague, useData } from "../App.tsx";
import { api, type Agenda, type AgendaItem } from "../api.ts";
import { Logo, TeamName, fmtDate, fmtKick, money, shortDate } from "../util.tsx";
import { recruitStars } from "./ratings.tsx";
import { GameTable, NewsList, Panel } from "./common.tsx";
import { CareerCard } from "./Career.tsx";

/** The dashboard's modules, in the order they appear; each can be turned off in "Customize". */
const MODULES = [
  { key: "team", label: "My Team" }, { key: "recruiting", label: "Recruiting" }, { key: "money", label: "Money" },
  { key: "stats", label: "Stats" }, { key: "league", label: "League" }, { key: "news", label: "News" }, { key: "calendar", label: "Calendar" },
] as const;
type ModuleKey = (typeof MODULES)[number]["key"];

/** Which modules show, saved in this browser for each league (all on until you change it). */
function useModules(id: string): [Set<ModuleKey>, (k: ModuleKey, on: boolean) => void] {
  const key = `cfb-home-modules:${id}`;
  const [off, setOff] = useState<ModuleKey[]>(() => { try { return JSON.parse(localStorage.getItem(key) ?? "[]"); } catch { return []; } });
  const on = new Set(MODULES.map((m) => m.key).filter((k) => !off.includes(k)));
  const set = (k: ModuleKey, show: boolean) => {
    const next = show ? off.filter((x) => x !== k) : [...new Set([...off, k])];
    setOff(next);
    localStorage.setItem(key, JSON.stringify(next));
  };
  return [on, set];
}

export function Home() {
  const { id, state, team } = useLeague();
  const my = state.user_team_id;
  const [mods, setMod] = useModules(id);
  const [editing, setEditing] = useState(false);
  const show = (k: ModuleKey) => mods.has(k);
  const myGames = useData(() => (my != null ? api.schedule(id, { team: String(my) }) : Promise.resolve([])), [my]);
  const today = useData(() => api.schedule(id, { date: state.date }), [state.date]);
  const headlines = useData(() => api.news(id, { stories: "0", limit: "12" }), []);
  const myStories = useData(() => (my != null ? api.news(id, { team: String(my), kind: "story", limit: "3" }) : Promise.resolve([])), [my]);
  const dash = useData(() => (my != null ? api.home(id) : Promise.resolve(null)), [my, state.date]);
  const recent = (myGames ?? []).filter((g) => g.status === "final").slice(-3);
  const next = (myGames ?? []).filter((g) => g.status !== "final").slice(0, 3);
  const rec = dash?.team.record ?? { w: 0, l: 0, cw: 0, cl: 0 };
  const mine = my != null;
  return (
    <>
      <div className="dash-tools">
        <button className="small" onClick={() => setEditing(!editing)}>{editing ? "Done" : "Customize dashboard"}</button>
        {editing && <span className="dash-pick">{MODULES.filter((m) => mine || (m.key !== "team" && m.key !== "recruiting" && m.key !== "money" && m.key !== "stats")).map((m) => (
          <label key={m.key}><input type="checkbox" checked={mods.has(m.key)} onChange={(e) => setMod(m.key, e.target.checked)} /> {m.label}</label>
        ))}</span>}
      </div>
      {state.champion != null && <div className="banner"><Logo team={team(state.champion)} size={40} /> {team(state.champion)?.school} are national champions</div>}
      {mine && state.my_next_game && <NextGame />}
      <div className="homegrid">
        <div>
          {state.agenda && <ThisTimeOfYear a={state.agenda} />}
          {mine && show("team") && (
            <div className="hometeam"><Panel title={<>My Team: {team(my)?.school} ({rec.w}-{rec.l}{rec.cw + rec.cl ? `, ${rec.cw}-${rec.cl} conf.` : ""}){dash?.team.rank ? <span className="muted"> · No. {dash.team.rank}</span> : null}</>}
              right={<><a href={`#/l/${id}/team/${my}`}>Roster</a> · <a href={`#/l/${id}/depth/${my}`}>Depth chart</a></>}>
              <h4>Up next</h4>
              <GameTable games={next} showDate />
              <h4>Recent</h4>
              <GameTable games={recent} showDate />
              {dash && dash.team.injured.length > 0 && (
                <>
                  <h4>Starters out</h4>
                  <table className="grid tight"><tbody>{dash.team.injured.map((x) => (
                    <tr key={x.pid}><td className="nowrap">{x.pos}</td><td><a href={`#/l/${id}/player/${x.pid}`}>{x.name}</a> <span className="muted small">{x.type}</span></td><td className="nowrap muted small">back {shortDate(x.back)}</td></tr>
                  ))}</tbody></table>
                </>
              )}
            </Panel></div>
          )}
        </div>
        <div>
          {state.career && <CareerCard c={state.career} />}
          {mine && show("stats") && dash && (
            <Panel title="Stats: team leaders" right={<a href={`#/l/${id}/stats/players`}>All stats</a>}>
              {dash.stats.team && dash.stats.team.gp > 0 && <p className="small muted">{(dash.stats.team.pf / dash.stats.team.gp).toFixed(1)} points a game scored, {(dash.stats.team.pa / dash.stats.team.gp).toFixed(1)} allowed</p>}
              {dash.stats.leaders.length ? (
                <table className="grid tight"><tbody>{dash.stats.leaders.map((x) => (
                  <tr key={x.key}><td className="muted">{x.label}</td><td>{x.pos} <a href={`#/l/${id}/player/${x.pid}`}>{x.name}</a></td><td className="num">{x.value}</td></tr>
                ))}</tbody></table>
              ) : <p className="muted small">No games played yet.</p>}
            </Panel>
          )}
          {mine && show("recruiting") && dash?.recruiting && (
            <Panel title={`Recruiting: class of ${dash.recruiting.cls}`} right={<><a href={`#/l/${id}/recruiting/board`}>Big board</a> · <a href={`#/l/${id}/recruiting/rankings`}>Class rankings</a></>}>
              <div className="dash-stats">
                <div><b>{dash.recruiting.rank ? `No. ${dash.recruiting.rank}` : "-"}</b><span>class rank</span></div>
                <div><b>{dash.recruiting.commits}</b><span>commits</span></div>
                <div><b>{dash.recruiting.signed}</b><span>signed</span></div>
                <div><b>{dash.recruiting.auto ? "Auto" : dash.recruiting.board}</b><span>{dash.recruiting.auto ? "staff runs the board" : "on your board"}</span></div>
              </div>
              {dash.recruiting.top.length > 0 ? (
                <table className="grid tight"><tbody>{dash.recruiting.top.map((p) => (
                  <tr key={p.pid}><td className="nowrap">{recruitStars(p.stars)}</td><td className="nowrap">{p.pos}</td><td><a href={`#/l/${id}/prospect/${p.pid}`}>{p.name}</a></td><td className="muted small">{p.signed ? "Signed" : "Committed"}</td></tr>
                ))}</tbody></table>
              ) : <p className="muted small">No commits yet.</p>}
            </Panel>
          )}
          {mine && show("money") && dash?.money.pool && (
            <Panel title="Money" right={<><a href={`#/l/${id}/payroll`}>Payroll</a> · <a href={`#/l/${id}/budget`}>Budget</a></>}>
              <div className="dash-stats">
                <div><b>{money(dash.money.pool.total)}</b><span>roster pool</span></div>
                <div><b>{money(dash.money.pool.signed)}</b><span>committed to players</span></div>
                <div><b className={dash.money.pool.room < 0 ? "down" : ""}>{money(dash.money.pool.room)}</b><span>room left</span></div>
                {dash.money.surplus != null && <div><b className={dash.money.surplus < 0 ? "down" : ""}>{money(dash.money.surplus)}</b><span>athletics budget surplus</span></div>}
              </div>
            </Panel>
          )}
          {show("calendar") && (
            <Panel title="Calendar" right={<a href={`#/l/${id}/calendar`}>Full calendar</a>}>
              <table className="grid"><tbody>{state.upcoming.map((e) => (
                <tr key={e.id}><td className="nowrap">{shortDate(e.date)}{e.end_date ? `–${shortDate(e.end_date)}` : ""}</td><td>{e.label}{e.approx ? <span className="muted"> (approx.)</span> : null}{!e.active ? <span className="tag">later milestone</span> : null}</td></tr>
              ))}</tbody></table>
            </Panel>
          )}
        </div>
        <div>
          {show("league") && (
            <>
              {dash?.league && (
                <Panel title={`League: ${dash.league.conference}`} right={<a href={`#/l/${id}/standings`}>Standings</a>}>
                  <table className="grid tight"><thead><tr><th></th><th className="num">Conf</th><th className="num">All</th></tr></thead><tbody>{dash.league.rows.filter((r, i) => i < 6 || r.team_id === my).map((r) => (
                    <tr key={r.team_id} className={r.team_id === my ? "mine" : ""}><td><span className="muted small">{dash.league!.rows.indexOf(r) + 1}</span> <Logo team={team(r.team_id)} size={18} /> <TeamName team={team(r.team_id)} league={id} /></td><td className="num">{r.cw}-{r.cl}</td><td className="num muted">{r.w}-{r.l}</td></tr>
                  ))}</tbody></table>
                </Panel>
              )}
              <Panel title="AP Top 25" right={<a href={`#/l/${id}/polls`}>Polls</a>}>
                {state.ap.length ? (
                  <table className="grid tight"><tbody>{state.ap.map((r, i) => (
                    <tr key={r.team_id} className={r.team_id === my ? "mine" : ""}><td className="num">{i + 1}</td><td><Logo team={team(r.team_id)} size={18} /> <TeamName team={team(r.team_id)} league={id} /></td><td className="num muted">{r.points}</td></tr>
                  ))}</tbody></table>
                ) : <p className="muted">The preseason poll comes out on the first day.</p>}
              </Panel>
              <Panel title={`Today: ${fmtDate(state.date)}`} right={<a href={`#/l/${id}/schedule/${state.date}`}>Full schedule</a>}>
                {today && today.length ? <GameTable games={today.slice(0, 15)} /> : <p className="muted">No games today.</p>}
              </Panel>
              {state.past.length > 0 && (
                <Panel title="Past seasons">
                  <table className="grid tight"><tbody>{[...state.past].reverse().map((y) => (
                    <tr key={y.year}>
                      <td className="num">{y.year}</td>
                      <td>{y.champion != null ? <><Logo team={team(y.champion)} size={18} /> {team(y.champion)?.school}</> : "-"}</td>
                      <td className="muted">{y.user ? `You: ${y.user.w}-${y.user.l}${y.user.rank ? `, No. ${y.user.rank}` : ""}` : ""}</td>
                    </tr>
                  ))}</tbody></table>
                </Panel>
              )}
            </>
          )}
          {show("news") && (
            <>
              {myStories && myStories.length > 0 && <Panel title="From your beat writer"><NewsList items={myStories} /></Panel>}
              <Panel title="Headlines" right={<a href={`#/l/${id}/news`}>All news</a>}>{headlines && <NewsList items={headlines} compact />}</Panel>
            </>
          )}
        </div>
      </div>
    </>
  );
}

/**
 * This time of year: what needs you now (most pressing first), what's on your radar but can't be acted on
 * yet, and the next dates that bring work. It replaces a flat list of notices that ignored the calendar.
 */
function ThisTimeOfYear({ a }: { a: Agenda }) {
  const { id } = useLeague();
  const href = (to: string) => `#/l/${id}/${to}`;
  if (!a.now.length && !a.watch.length && !a.ahead.length) return null;
  return (
    <div className="needsyou agenda">
      <h3 className="agenda-head">{a.label}{a.now.length > 0 && <span className="right count">{a.now.length} need{a.now.length === 1 ? "s" : ""} you</span>}</h3>
      <p className="small muted agenda-blurb">{a.blurb}</p>
      {a.now.length > 0 ? (
        <>
          <h4>Needs you now</h4>
          <Items items={a.now} href={href} />
        </>
      ) : <p className="small muted">Nothing pressing today.</p>}
      {a.watch.length > 0 && (
        <>
          <h4>Keep an eye on</h4>
          <Items items={a.watch} href={href} watch />
        </>
      )}
      {a.ahead.length > 0 && (
        <>
          <h4>Coming up for you</h4>
          <table className="grid tight"><tbody>{a.ahead.map((x) => (
            <tr key={x.label + x.date}><td className="nowrap">{shortDate(x.date)}{x.end ? `–${shortDate(x.end)}` : ""}</td><td><a href={href(x.to)}>{x.label}</a> <span className="small muted">{x.what}</span></td></tr>
          ))}</tbody></table>
        </>
      )}
    </div>
  );
}

/** Agenda items, each with the date it's due by (the opener, the deadline, the end of the week). */
function Items({ items, href, watch }: { items: AgendaItem[]; href: (to: string) => string; watch?: boolean }) {
  const { state } = useLeague();
  return (
    <table className={`grid tight agenda-items${watch ? " watch" : ""}`}><tbody>{items.map((x) => (
      <tr key={x.key} className={x.urgent ? "urgent" : ""}>
        <td className="nowrap due">{x.due ? (x.due === state.date ? "Today" : `${watch ? "" : "By "}${shortDate(x.due)}`) : ""}</td>
        <td><a href={href(x.to)}>{x.text}</a>{x.why && <span className="small muted"> {x.why}</span>}</td>
      </tr>
    ))}</tbody></table>
  );
}

/** The next game, scorebug style: who, where and when, with the week's prep one click away. */
function NextGame() {
  const { id, state, team, rank } = useLeague();
  const g = state.my_next_game!;
  const side = (tid: number) => {
    const t = team(tid), r = rank(tid);
    return <a className="ng-team" href={`#/l/${id}/team/${tid}`}><Logo team={t} size={44} /><span className="ng-name">{r ? <span className="ng-rank">#{r}</span> : null}{t?.school}</span></a>;
  };
  const today = g.date === state.date;
  return (
    <section className={"nextgame" + (today ? " today" : "")}>
      <div className="ng-when mono">{today ? "GAME DAY" : "UP NEXT"} · {fmtDate(g.date).toUpperCase()}{g.kickoff_et ? ` · ${fmtKick(g.kickoff_et).toUpperCase()}` : ""}</div>
      <div className="ng-match">{side(g.away_id)}<span className="ng-at">{g.neutral ? "vs" : "at"}</span>{side(g.home_id)}</div>
      <div className="ng-go">
        {today ? <><a className="button primary" href={`#/l/${id}/live`}>Play it live</a><span className="small muted">or sim the day and your coordinators play it</span></>
          : <><a className="button" href={`#/l/${id}/strategy/reports`}>Scout report</a><a className="button primary" href={`#/l/${id}/plan`}>Game plan</a></>}
      </div>
    </section>
  );
}

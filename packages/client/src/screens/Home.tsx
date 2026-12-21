import { useLeague, useData } from "../App.tsx";
import { api, type Agenda } from "../api.ts";
import { Logo, TeamName, fmtDate, shortDate } from "../util.tsx";
import { GameTable, NewsList, Panel } from "./common.tsx";
import { CareerCard } from "./Career.tsx";

export function Home() {
  const { id, state, team } = useLeague();
  const my = state.user_team_id;
  const myGames = useData(() => (my != null ? api.schedule(id, { team: String(my) }) : Promise.resolve([])), [my]);
  const today = useData(() => api.schedule(id, { date: state.date }), [state.date]);
  const headlines = useData(() => api.news(id, { stories: "0", limit: "12" }), []);
  const myStories = useData(() => (my != null ? api.news(id, { team: String(my), kind: "story", limit: "3" }) : Promise.resolve([])), [my]);
  const recent = (myGames ?? []).filter((g) => g.status === "final").slice(-3);
  const next = (myGames ?? []).filter((g) => g.status !== "final").slice(0, 3);
  const rec = (myGames ?? []).filter((g) => g.status === "final").reduce((r, g) => {
    const won = (g.home_id === my) === (g.home_score! > g.away_score!);
    return won ? { ...r, w: r.w + 1 } : { ...r, l: r.l + 1 };
  }, { w: 0, l: 0 });
  return (
    <div className="cols">
      <div>
        {state.champion != null && <div className="banner"><Logo team={team(state.champion)} size={40} /> {team(state.champion)?.school} are national champions</div>}
        {my != null && state.my_next_game?.date === state.date && (
          <div className="banner gameday">
            Game day: {team(state.my_next_game.away_id)?.school} {state.my_next_game.neutral ? "vs" : "at"} {team(state.my_next_game.home_id)?.school}
            <a className="button primary" href={`#/l/${id}/live`}>Play it live</a>
            <span className="small muted">or sim the day and your coordinators play it</span>
          </div>
        )}
        {state.agenda && <ThisTimeOfYear a={state.agenda} />}
        {my != null && (
          <Panel title={`${team(my)?.school} (${rec.w}-${rec.l})`} right={<a href={`#/l/${id}/team/${my}`}>Team page</a>}>
            <h4>Up next</h4>
            <GameTable games={next} showDate />
            <h4>Recent</h4>
            <GameTable games={recent} showDate />
          </Panel>
        )}
        <Panel title={`Today: ${fmtDate(state.date)}`} right={<a href={`#/l/${id}/schedule/${state.date}`}>Full schedule</a>}>
          {today && today.length ? <GameTable games={today.slice(0, 15)} /> : <p className="muted">No games today.</p>}
        </Panel>
        <Panel title="Coming up" right={<a href={`#/l/${id}/calendar`}>Calendar</a>}>
          <table className="grid"><tbody>{state.upcoming.map((e) => (
            <tr key={e.id}><td className="nowrap">{shortDate(e.date)}{e.end_date ? `–${shortDate(e.end_date)}` : ""}</td><td>{e.label}{e.approx ? <span className="muted"> (approx.)</span> : null}{!e.active ? <span className="tag">later milestone</span> : null}</td></tr>
          ))}</tbody></table>
        </Panel>
      </div>
      <div>
        {state.career && <CareerCard c={state.career} />}
        <Panel title="AP Top 25" right={<a href={`#/l/${id}/polls`}>Polls</a>}>
          {state.ap.length ? (
            <table className="grid tight"><tbody>{state.ap.map((r, i) => (
              <tr key={r.team_id} className={r.team_id === my ? "mine" : ""}><td className="num">{i + 1}</td><td><Logo team={team(r.team_id)} size={18} /> <TeamName team={team(r.team_id)} league={id} /></td><td className="num muted">{r.points}</td></tr>
            ))}</tbody></table>
          ) : <p className="muted">The preseason poll comes out on the first day.</p>}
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
        {myStories && myStories.length > 0 && <Panel title="From your beat writer"><NewsList items={myStories} /></Panel>}
        <Panel title="Headlines" right={<a href={`#/l/${id}/news`}>All news</a>}>{headlines && <NewsList items={headlines} compact />}</Panel>
      </div>
    </div>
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
      <div className="agenda-head"><h3>{a.label}</h3><span className="small muted">{a.blurb}</span></div>
      {a.now.length > 0 ? (
        <>
          <h4>Needs you now</h4>
          <ul>{a.now.map((x) => (
            <li key={x.key} className={x.urgent ? "urgent" : ""}><a href={href(x.to)}>{x.text}</a>{x.why && <span className="small muted"> {x.why}</span>}</li>
          ))}</ul>
        </>
      ) : <p className="small muted">Nothing pressing today.</p>}
      {a.watch.length > 0 && (
        <>
          <h4>Keep an eye on</h4>
          <ul className="watch">{a.watch.map((x) => (
            <li key={x.key}><a href={href(x.to)}>{x.text}</a>{x.why && <span className="small muted"> {x.why}</span>}</li>
          ))}</ul>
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

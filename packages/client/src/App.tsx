import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api, subscribe, type LeagueState, type Team } from "./api.ts";
import { go, useRoute } from "./router.ts";
import { Logo, fmtDate, onColor } from "./util.tsx";
import { Start, NewLeague } from "./screens/Start.tsx";
import { Home } from "./screens/Home.tsx";
import { CalendarScreen } from "./screens/Calendar.tsx";
import { Schedule } from "./screens/Schedule.tsx";
import { Standings } from "./screens/Standings.tsx";
import { Conferences } from "./screens/Conferences.tsx";
import { Polls } from "./screens/Polls.tsx";
import { Writers, WriterPage } from "./screens/Writers.tsx";
import { News } from "./screens/News.tsx";
import { Inbox } from "./screens/Inbox.tsx";
import { TeamPage } from "./screens/Team.tsx";
import { GamePage } from "./screens/Game.tsx";
import { Postseason } from "./screens/Postseason.tsx";
import { SettingsScreen } from "./screens/Settings.tsx";
import { PlayerPage } from "./screens/Players.tsx";
import { DepthScreen } from "./screens/Depth.tsx";
import { LiveScreen } from "./screens/Live.tsx";
import { PlanScreen } from "./screens/Plan.tsx";
import { AwardsScreen } from "./screens/Awards.tsx";
import { CareerScreen } from "./screens/Career.tsx";
import { DevelopmentScreen } from "./screens/Development.tsx";
import { PayrollScreen } from "./screens/Payroll.tsx";
import { CollectiveScreen } from "./screens/Collective.tsx";
import { BudgetScreen } from "./screens/Budget.tsx";
import { FrontOfficeScreen } from "./screens/FrontOffice.tsx";
import { RecruitingScreen } from "./screens/Recruiting.tsx";
import { ProspectPage } from "./screens/Prospect.tsx";
import { PitchPage } from "./screens/Pitch.tsx";
import { DraftScreen } from "./screens/Draft.tsx";
import { RetentionScreen } from "./screens/Retention.tsx";
import { RenewalsScreen } from "./screens/Renewals.tsx";
import { PortalScreen } from "./screens/Portal.tsx";
import { StaffScreen } from "./screens/Staff.tsx";
import { CoachesScreen, CoachPage } from "./screens/Coaches.tsx";
import { StatsScreen } from "./screens/Stats.tsx";
import { StrategyScreen } from "./screens/Strategy.tsx";

export interface LeagueCtx {
  id: string;
  state: LeagueState;
  teams: Map<number, Team>;
  /** Bumped on every change pushed from the server, so screens refetch. */
  version: number;
  team: (id: number) => Team | undefined;
  rank: (id: number) => number | null;
}

const Ctx = createContext<LeagueCtx | null>(null);
export const useLeague = () => useContext(Ctx)!;

/** Refetch `load` whenever the league changes. */
export function useData<T>(load: () => Promise<T>, deps: unknown[]): T | null {
  const { version } = useLeague();
  const [data, setData] = useState<T | null>(null);
  useEffect(() => {
    let live = true;
    load().then((d) => live && setData(d)).catch(() => {});
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, ...deps]);
  return data;
}

export function App() {
  const route = useRoute();
  if (route[0] === "new") return <NewLeague />;
  if (route[0] === "l" && route[1]) return <LeagueShell id={route[1]} screen={route[2] || "home"} arg={route[3]} sub={route[4]} />;
  return <Start />;
}

/** The menu: a few sections, each with its pages. `mine` pages need a team; `on` says which screens belong to a page. */
interface NavPage { label: string; href: (id: string, my: number | null) => string; on: (screen: string, arg: string | undefined, my: number | null) => boolean; mine?: boolean }
interface NavSection { key: string; label: string; pages: NavPage[] }
const page = (label: string, path: string, screens: string[] = [path.split("/")[0]], mine = false): NavPage => ({
  label, mine, href: (id) => `#/l/${id}/${path}`,
  on: (screen, arg) => screens.includes(screen) && (!path.includes("/") || arg === path.split("/")[1]),
});
const myPage = (label: string, screen: string): NavPage => ({
  label, mine: true, href: (id, my) => `#/l/${id}/${screen}/${my}`, on: (s, arg, my) => s === screen && Number(arg) === my,
});
const NAV: NavSection[] = [
  { key: "home", label: "Home", pages: [page("Dashboard", "home"), page("Inbox", "inbox", ["inbox"], true), page("News", "news"), page("Calendar", "calendar")] },
  { key: "team", label: "My Team", pages: [myPage("Roster", "team"), myPage("Depth chart", "depth"), page("Retention", "retention", ["retention"], true), page("Renewals", "renewals", ["renewals"], true), page("Game day", "live", ["live"], true)] },
  // Every call about where the staff's time and money go, each with its own screen.
  { key: "strategy", label: "Strategy", pages: [page("Overview", "strategy/overview", ["strategy"], true), page("Scouting", "strategy/scouting", ["strategy"], true),
    page("Scout reports", "strategy/reports", ["strategy"], true), page("Development", "development", ["development"], true), page("Game plan", "plan", ["plan"], true), page("Staff", "staff", ["staff"], true)] },
  { key: "recruiting", label: "Recruiting", pages: [page("Big board", "recruiting/board", ["recruiting"], true), page("Transfer portal", "portal"), page("Prospects", "recruiting/list", ["recruiting"]), page("NIL tracker", "recruiting/nil", ["recruiting"], true),
    page("Map", "recruiting/map", ["recruiting"]), page("Class rankings", "recruiting/rankings", ["recruiting"])] },
  { key: "money", label: "Money", pages: [page("Front office", "front", ["front"], true), page("Payroll", "payroll", ["payroll"], true), page("Collective", "collective", ["collective"], true), page("Budget", "budget", ["budget"], true)] },
  { key: "stats", label: "Stats", pages: [page("Players", "stats/players", ["stats"]), page("Teams", "stats/teams", ["stats"]), page("Leaders", "stats/leaders", ["stats"]), page("History", "stats/history", ["stats"])] },
  { key: "league", label: "League", pages: [page("Schedule", "schedule"), page("Standings", "standings"), page("Conferences", "conferences"), page("Polls", "polls"), page("Postseason", "postseason"),
    page("Awards", "awards"), page("Coaching carousel", "coaches", ["coaches", "coach"]), page("NFL draft", "draft"), page("Writers", "writers", ["writers", "writer"])] },
  { key: "office", label: "Office", pages: [page("Career", "career", ["career"], true), page("Settings", "settings")] },
];
/** Which section a screen belongs to (pages about other teams, games and players sit under League). */
function sectionOf(screen: string, arg: string | undefined, my: number | null): string {
  for (const sec of NAV) if (sec.pages.some((p) => p.on(screen, arg, my))) return sec.key;
  if (screen === "prospect" || screen === "pitch") return "recruiting";
  if (screen === "player" || screen === "team" || screen === "depth" || screen === "game") return "league";
  return "home";
}

function LeagueShell({ id, screen, arg, sub }: { id: string; screen: string; arg?: string; sub?: string }) {
  const [state, setState] = useState<LeagueState | null>(null);
  const [teams, setTeams] = useState<Map<number, Team>>(new Map());
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const refresh = useCallback(() => { api.state(id).then(setState).catch((e) => setErr(e.message)); setVersion((v) => v + 1); }, [id]);
  const loadTeams = useCallback(() => api.teams(id).then((t) => setTeams(new Map(t.map((x) => [x.id, x])))), [id]);
  useEffect(() => { loadTeams(); refresh(); }, [id, refresh, loadTeams]);
  // Teams change conferences when the conferences are edited and at a new season.
  const year = state?.year;
  useEffect(() => { if (year != null) loadTeams(); }, [year, loadTeams]);
  useEffect(() => subscribe(id, (m) => {
    refresh();
    if (m.type === "action" && m.action.type === "set_conferences") loadTeams();
    if (m.type === "days" && m.news?.length) setToast(m.news[m.news.length - 1].headline);
  }), [id, refresh]);
  useEffect(() => { if (toast) { const t = setTimeout(() => setToast(null), 5000); return () => clearTimeout(t); } }, [toast]);

  const ctx = useMemo<LeagueCtx | null>(() => state && {
    id, state, teams, version, team: (t) => teams.get(t),
    rank: (t) => { const i = state.ap.findIndex((r) => r.team_id === t); return i >= 0 ? i + 1 : null; },
  }, [id, state, teams, version]);

  if (err) return <div className="page"><p className="error">{err}</p><a href="#/">Back to leagues</a></div>;
  if (!ctx || !state) return <div className="page muted">Loading league...</div>;
  return <Shell id={id} screen={screen} arg={arg} sub={sub} ctx={ctx} state={state} teams={teams} busy={busy} setBusy={setBusy} toast={toast} setToast={setToast} />;
}

/** The league's frame: the top bar in your school's colors, the menu and the page. */
function Shell({ id, screen, arg, sub, ctx, state, teams, busy, setBusy, toast, setToast }: {
  id: string; screen: string; arg?: string; sub?: string; ctx: LeagueCtx; state: LeagueState; teams: Map<number, Team>; busy: boolean;
  setBusy: (b: boolean) => void; toast: string | null; setToast: (t: string | null) => void;
}) {
  const my = state.user_team_id != null ? teams.get(state.user_team_id) : undefined;
  const bg = my?.color ?? "#2774ae", fg = onColor(bg), alt = my?.alt_color ?? "#c9a227";
  // Your school's colors run through the whole game (accents, headings, highlights).
  useEffect(() => {
    const r = document.documentElement.style;
    r.setProperty("--team", bg); r.setProperty("--team2", alt); r.setProperty("--onteam", fg);
  }, [bg, alt, fg]);

  const sim = async (kind: string, extra: Record<string, string> = {}) => {
    setBusy(true);
    try { await api.act(id, "sim", { kind, ...extra }); } catch (e) { setToast((e as Error).message); }
    setBusy(false);
  };

  const next = state.my_next_game, myId = my?.id ?? null;
  const opp = next && myId != null ? teams.get(next.home_id === myId ? next.away_id : next.home_id) : undefined;
  const oppRank = opp ? ctx.rank(opp.id) : null;
  return (
    <Ctx.Provider value={ctx}>
      <div className="app">
      <Nav id={id} screen={screen} arg={arg} my={myId} myTeam={my} gameday={next?.date === state.date} unread={state.inbox_unread ?? 0} todo={state.agenda?.now.map((x) => x.to) ?? []} />
      <div className="appmain">
      <header className="topbar">
        <span className="histnav">
          <button title="Back (Alt+Left)" aria-label="Back" onClick={() => history.back()}>‹</button>
          <button title="Forward (Alt+Right)" aria-label="Forward" onClick={() => history.forward()}>›</button>
        </span>
        {my ? <a className="myteam" href={`#/l/${id}/team/${my.id}`}>{my.school} {my.mascot}</a> : <a className="myteam" href="#/">CFB Dynasty</a>}
        <div className="status mono">{state.year} · {fmtDate(state.date).toUpperCase()} · {state.name}</div>
        {next && opp && <a className="nextchip mono" href={next.date === state.date ? `#/l/${id}/live` : `#/l/${id}/game/${next.id}`}>
          {next.date === state.date ? "GAME DAY" : "NEXT"}: {next.home_id === myId ? "vs" : "@"} {oppRank ? `#${oppRank} ` : ""}{opp.abbr ?? opp.school} · {fmtDate(next.date).split(", ")[1].toUpperCase()}</a>}
        <SimControls busy={busy} done={state.done} year={state.year} onSim={sim} date={state.date} />
      </header>
      <Pages id={id} screen={screen} arg={arg} my={myId} gameday={next?.date === state.date} unread={state.inbox_unread ?? 0} todo={state.agenda?.now.map((x) => x.to) ?? []} />
      <main className="page">
        {screen === "home" && <Home />}
        {screen === "calendar" && <CalendarScreen />}
        {screen === "schedule" && <Schedule date={arg} />}
        {screen === "standings" && <Standings />}
        {screen === "conferences" && <Conferences />}
        {screen === "polls" && <Polls date={arg} />}
        {screen === "postseason" && <Postseason />}
        {screen === "writers" && <Writers />}
        {screen === "writer" && arg && <WriterPage wid={Number(arg)} />}
        {screen === "news" && <News />}
        {screen === "inbox" && <Inbox />}
        {screen === "team" && arg && <TeamPage key={arg} tid={Number(arg)} tab={sub} />}
        {screen === "game" && arg && <GamePage gid={Number(arg)} />}
        {screen === "settings" && <SettingsScreen />}
        {screen === "player" && arg && <PlayerPage key={arg} pid={Number(arg)} tab={sub} />}
        {screen === "depth" && arg && <DepthScreen tid={Number(arg)} />}
        {screen === "live" && <LiveScreen />}
        {screen === "plan" && <PlanScreen />}
        {screen === "awards" && <AwardsScreen />}
        {screen === "career" && <CareerScreen />}
        {screen === "development" && <DevelopmentScreen />}
        {screen === "payroll" && <PayrollScreen tid={arg ? Number(arg) : undefined} />}
        {screen === "collective" && <CollectiveScreen tid={arg ? Number(arg) : undefined} />}
        {screen === "budget" && <BudgetScreen tid={arg ? Number(arg) : undefined} />}
        {screen === "front" && <FrontOfficeScreen tid={arg ? Number(arg) : undefined} />}
        {screen === "recruiting" && <RecruitingScreen sub={arg ?? "list"} />}
        {screen === "prospect" && arg && <ProspectPage pid={Number(arg)} />}
        {screen === "pitch" && arg && <PitchPage pid={Number(arg)} />}
        {screen === "stats" && <StatsScreen key={`${arg}/${sub}`} sub={arg ?? "players"} year={sub ? Number(sub) : undefined} />}
        {screen === "draft" && <DraftScreen />}
        {screen === "retention" && <RetentionScreen />}
        {screen === "renewals" && <RenewalsScreen />}
        {screen === "portal" && <PortalScreen />}
        {screen === "staff" && <StaffScreen />}
        {screen === "strategy" && <StrategyScreen sub={arg ?? "overview"} />}
        {screen === "coaches" && <CoachesScreen />}
        {screen === "coach" && arg && <CoachPage key={arg} cid={Number(arg)} />}
      </main>
      </div>
      </div>
      {toast && <div className="toast" onClick={() => setToast(null)}>{toast}</div>}
    </Ctx.Provider>
  );
}

interface NavProps { id: string; screen: string; arg?: string; my: number | null; gameday: boolean; unread: number; todo: string[] }
function navHelpers({ id, screen, my, gameday, todo }: NavProps) {
  // Pages with something on this time of year's agenda get a dot, and so do their sections.
  const want = new Set(todo.map((to) => `#/l/${id}/${to}`));
  const due = (p: NavPage) => want.has(p.href(id, my));
  const visible = (p: NavPage) => (!p.mine || my != null) && (p.label !== "Game day" || gameday || screen === "live");
  return { due, visible };
}

/** The sections, down the left rail. */
function Nav(props: NavProps & { myTeam?: Team }) {
  const { id, screen, arg, my, gameday, unread, myTeam } = props;
  const cur = sectionOf(screen, arg, my);
  const { due, visible } = navHelpers(props);
  return (
    <nav className="rail" aria-label="Sections">
      <a className="raillogo" href={myTeam ? `#/l/${id}/team/${myTeam.id}` : "#/"} title={myTeam ? myTeam.school : "CFB Dynasty"} style={myTeam ? { background: myTeam.color ?? undefined } : undefined}>
        {myTeam ? <Logo team={myTeam} size={30} /> : "CFB"}
      </a>
      {NAV.filter((x) => x.pages.some(visible)).map((x) => {
        const first = x.pages.find(visible)!;
        const dot = (x.key === "team" && gameday) || (x.key !== cur && x.pages.some((p) => visible(p) && due(p)));
        return <a key={x.key} href={first.href(id, my)} className={x.key === cur ? "on" : ""}>
          {x.label}
          {dot ? <span className="dot" title={x.key === "team" && gameday ? "Game day" : "Something here needs you"} /> : null}
          {x.key === "home" && my != null && unread > 0 && <span className="badge" title="Unread messages">{unread}</span>}
        </a>;
      })}
      <a className="railhome" href="#/" title="All leagues">Leagues</a>
    </nav>
  );
}

/** The open section's pages, as tabs under the top bar. */
function Pages(props: NavProps) {
  const { id, screen, arg, my, unread } = props;
  const { due, visible } = navHelpers(props);
  const sec = NAV.find((x) => x.key === sectionOf(screen, arg, my))!;
  return (
    <nav className="pages" aria-label="Pages">
      {sec.pages.filter(visible).map((p) => <a key={p.label} href={p.href(id, my)} className={(p.on(screen, arg, my) ? "on" : "") + (p.label === "Game day" ? " gameday" : "")}>{p.label}{p.label === "Inbox" && unread > 0 && <span className="badge">{unread}</span>}{due(p) && <span className="dot" title="Needs you now" />}</a>)}
    </nav>
  );
}

function SimControls({ busy, done, year, onSim, date }: { busy: boolean; done: boolean; year: number; onSim: (k: string, x?: Record<string, string>) => void; date: string }) {
  const [to, setTo] = useState("");
  // Simming on after the season ends rolls the league into the next one.
  if (done) return (
    <div className="sim">
      <span className="pill">{year} season complete</span>
      <button disabled={busy} onClick={() => onSim("day")}>Start the {year + 1} season</button>
      {busy && <span className="spinner" />}
    </div>
  );
  return (
    <div className="sim">
      <button disabled={busy} onClick={() => onSim("day")}>+1 day</button>
            <button disabled={busy} onClick={() => onSim("my_next_game")}>To my game</button>
      <span className="simdate">
        <input type="date" value={to} min={date} onChange={(e) => setTo(e.target.value)} />
        <button disabled={busy || !to} onClick={() => onSim("date", { date: to })}>Go</button>
      </span>
      <button disabled={busy} onClick={() => confirm("Sim to the end of the season?") && onSim("end_of_season")}>End of season</button>
      <button className="primary" disabled={busy} onClick={() => onSim("next_event")}>Sim to next event</button>
      {busy && <span className="spinner" />}
    </div>
  );
}

export { go };

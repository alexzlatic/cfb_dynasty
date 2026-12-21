import { addDays, daysBetween, formatDate, weekday, type ISODate } from "./dates.ts";
import { CAROUSEL_CLOSE } from "./carousel.ts";
import { LAB_SLOTS } from "./hidden.ts";
import type { Season } from "./season.ts";
import type { CalEvent } from "./types.ts";

/**
 * What the coach should be looking at right now. The year has a rhythm (fall camp, game weeks, December's
 * renewals and signings, January's portal, signing day) and each stretch has its own pressing calls. The
 * agenda names the phase, the things that need you now (in order of urgency), what's on your radar but
 * can't be acted on yet, and the next few dates that will bring new work. A notice about something you
 * can't do yet (a player who can only leave once the portal opens) is a "watch" item, not a "now" one.
 */
export type AgendaPhase = "preseason" | "season" | "stretch" | "december" | "portal" | "signing" | "offseason";

export interface AgendaItem {
  /** Stable key, so the client can tell items apart. */
  key: string;
  text: string;
  /** One line on why now, or when it becomes actionable. */
  why?: string;
  /** Client route under the league, e.g. "depth/12" or "recruiting/board". */
  to: string;
  /** When it's due: the deadline, the game it's for, or the day the week's hours reset. */
  due: ISODate | null;
  /** Deadline-type items (answers due, a window closing) sort first. */
  urgent?: boolean;
}

export interface Agenda {
  phase: AgendaPhase;
  label: string;
  blurb: string;
  now: AgendaItem[];
  watch: AgendaItem[];
  /** The next dates that bring work, with what you'll do then. */
  ahead: { date: ISODate; end: ISODate | null; label: string; what: string; to: string }[];
}

const short = (d: ISODate) => formatDate(d, false).split(", ")[1];
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const PHASES: Record<AgendaPhase, { label: string; blurb: string }> = {
  preseason: { label: "Fall camp", blurb: "Set the team up before the opener: the depth chart, redshirts, the game plan and where your staff's time goes." },
  season: { label: "Game weeks", blurb: "Each week: prepare for the next opponent, keep the lineup healthy and use your recruiting hours." },
  stretch: { label: "The stretch run", blurb: "The last weeks of the regular season. Players are starting to think about next year, so talks now count." },
  december: { label: "December", blurb: "Renewal talks, the early signing period and the coaching carousel, alongside the postseason." },
  portal: { label: "Transfer portal window", blurb: "Players who didn't renew can leave, and you can bid on everyone else's." },
  signing: { label: "Closing the class", blurb: "Finish your recruiting class before national signing day." },
  offseason: { label: "Offseason", blurb: "The season is complete." },
};

/** What each calendar event will ask of you, for the "ahead" list (events not listed here bring no work). */
const AHEAD: Partial<Record<CalEvent["type"], { what: string; to: (me: number) => string }>> = {
  early_signing: { what: "Your unsigned commits can sign. Keep them warm until then.", to: () => "recruiting/board" },
  coaching_carousel: { what: "Coaches get fired and hired. Fill any staff openings and answer job offers.", to: () => "staff" },
  renewal_talks: { what: "Decide who to keep for next season and what to pay them.", to: () => "renewals" },
  portal_window: { what: "Players who didn't renew can leave, and you can bid on transfers.", to: () => "portal" },
  draft_deadline: { what: "Underclassmen decide whether to turn pro.", to: () => "draft" },
  signing_day: { what: "Last day to sign your class.", to: () => "recruiting/board" },
  selection: { what: "The postseason field is set.", to: () => "postseason" },
};

export function phaseOf(S: Season, me: number | null): AgendaPhase {
  const s = S.state, d = s.date;
  if (S.done) return "offseason";
  const regular = s.games.filter((g) => g.kind === "regular");
  const mine = me == null ? regular : regular.filter((g) => g.home_id === me || g.away_id === me);
  const opener = (mine.length ? mine : regular).reduce<ISODate | null>((m, g) => (m == null || g.date < m ? g.date : m), null);
  const ev = (t: CalEvent["type"]) => s.events.find((e) => e.type === t);
  // The regular season ends at conference championship weekend (a stray game like Army-Navy comes later).
  const champ = ev("conf_championships")?.date ?? regular.reduce<ISODate | null>((m, g) => (m == null || g.date > m ? g.date : m), null);
  const portal = ev("portal_window");
  if (opener && d < opener) return "preseason";
  if (champ && d < champ) return daysBetween(d, champ) <= 21 ? "stretch" : "season";
  if (portal && d < portal.date) return "december";
  if (portal && d <= (portal.end_date ?? portal.date)) return "portal";
  return "signing";
}

/** The user team's agenda for today (null without a team). */
export function agenda(S: Season): Agenda | null {
  const s = S.state, me = s.user_team_id;
  if (me == null) return null;
  const phase = phaseOf(S, me);
  const now: AgendaItem[] = [], watch: AgendaItem[] = [];
  const d = s.date;
  const ev = (t: CalEvent["type"]) => s.events.find((e) => e.type === t);
  const portalEv = ev("portal_window"), talksEv = ev("renewal_talks");
  const next = S.nextUserGame();
  const opp = next ? S.team(next.home_id === me ? next.away_id : next.home_id) : null;
  const done = S.done;
  // Staff hours and scout trips are set a week at a time, Monday to Sunday.
  const monday = addDays(d, 7 - ((weekday(d) + 6) % 7));
  const sunday = addDays(monday, -1);
  const opener = s.games.filter((g) => g.kind === "regular" && (g.home_id === me || g.away_id === me)).reduce<ISODate | null>((m, g) => (m == null || g.date < m ? g.date : m), null);

  // Career: job offers and staff openings wait on you whenever they come.
  const co = s.coaching;
  for (const o of co?.offers ?? []) {
    if (o.status !== "open") continue;
    now.push({ key: `offer:${o.team_id}`, text: `${S.team(o.team_id).school} offers you their head coaching job`, to: "career", urgent: true, due: o.expires });
  }
  const openings = (co?.openings ?? []).filter((o) => o.team_id === me && !o.declined && o.role !== "HC");
  if (openings.length) now.push({ key: "openings", text: `Hire ${openings.length === 1 ? `a new ${openings[0].role}` : `${openings.length} assistants`} for your staff`, why: "Unfilled jobs cost you development and recruiting time.", to: "staff", urgent: true, due: co?.open ? CAROUSEL_CLOSE(co.year) : null });

  // Contract answers due.
  const offers = Object.entries(s.contract_offers ?? {}).filter(([, o]) => o.answer <= addDays(d, 1));
  if (offers.length) now.push({ key: "answers", text: `${plural(offers.length, "answer")} to your contract offers due by tomorrow`, to: "retention", urgent: true, due: offers.map(([, o]) => o.answer).sort()[0] });

  if (!done) {
    // The next game: practice and the game plan, once it's this week.
    if (next && opp && next.date > d && daysBetween(d, next.date) <= 6) {
      const film = S.scoutReport();
      const found = film && film.opponent === opp.id ? film.insights.length : 0;
      now.push({ key: "gameweek", text: `Game week: ${next.home_id === me ? "" : next.neutral ? "vs " : "at "}${opp.school}`,
        why: found ? `Your staff found ${plural(found, "thing")} on film. Set the game plan and practice to match.` : "Set the game plan and the week's practice.", to: "plan", due: next.date });
    }
    if (next && phase !== "preseason") {
      const hurt = S.injured(me).filter((i) => i.starter);
      if (hurt.length) now.push({ key: "injuries", text: `${plural(hurt.length, "starter")} out injured`, why: "Your backups move up on their own; check the depth chart is how you want it.", to: `depth/${me}`, due: next.date });
    }
  }

  if (phase === "preseason") {
    const vs = next && opp ? ` for ${opp.school}` : "";
    if (!s.depth?.[me]) now.push({ key: "depth", text: `Set your depth chart${vs}`, why: "It's still the staff's default lineup.", to: `depth/${me}`, due: opener });
    if (!(s.redshirts ?? []).length) now.push({ key: "redshirts", text: "Pick your redshirts", why: "A redshirt can play four games and keep the year. Choose before the opener.", to: `depth/${me}`, due: opener });
    if (!s.game_plan) now.push({ key: "plan", text: `Set your game plan${vs}`, why: "Tempo, aggressiveness and run/pass lean.", to: "plan", due: opener });
  }

  if (!done && phase !== "portal" && phase !== "signing") {
    const lab = Object.keys(s.lab ?? {}).length;
    if (lab < LAB_SLOTS) now.push({ key: "lab", text: `${plural(LAB_SLOTS - lab, "development slot")} unassigned`, why: "Pick what your coaches work on with each player; every day without one is growth lost.", to: "development", due: phase === "preseason" ? opener : next?.date ?? null });
  }

  // Recruiting runs from the first day to signing day.
  const st = s.recruiting;
  if (st && !done) {
    const u = st.user;
    const cls = s.year + 1;
    const commits = st.prospects.filter((p) => p.cls === cls && p.commit?.team === me);
    const unsigned = commits.filter((p) => !p.commit!.signed);
    if (!(u.board ?? []).length && !u.auto) now.push({ key: "board", text: "Build your big board", why: `Pick the ${cls} recruits you want; your staff's hours go to them.`, to: "recruiting/board", due: sunday });
    else if (!u.auto) {
      const w = S.recruitLedger();
      const spare = Math.floor(w.contact - w.board);
      if (spare >= 2) now.push({ key: "hours", text: `${spare} recruiting hours unassigned this week`, why: "Unused hours are lost when the week ends.", to: "recruiting/board", due: sunday });
      const home = next && next.home_id === me && next.date >= d && daysBetween(d, next.date) <= 6;
      if (home && w.hc.left > 0 && phase !== "preseason") now.push({ key: "visits", text: "Home game: bring recruits in on official visits", why: "A visit on a game day is your strongest pitch.", to: "recruiting/board", due: next!.date });
    }
    const plan = S.scoutingPlan();
    if (plan && !plan.assignments.length && phase !== "signing") now.push({ key: "scouts", text: "Give your scouts assignments", why: "Unscouted recruits' ratings are guesses.", to: "strategy/scouting", due: sunday });
    const early = ev("early_signing"), sign = ev("signing_day");
    if (early && early.date > d && daysBetween(d, early.date) <= 14 && unsigned.length)
      now.push({ key: "early", text: `Early signing period: ${plural(unsigned.length, "commit")} to sign`, why: "Keep their hours up so nobody flips first.", to: "recruiting/board", urgent: daysBetween(d, early.date) <= 7, due: early.date });
    if (sign && phase === "signing" && sign.date >= d)
      now.push({ key: "signing", text: `National signing day: ${plural(commits.length, "commit")} so far`, why: unsigned.length ? `${unsigned.length} still unsigned.` : "Fill your last spots.", to: "recruiting/board", urgent: daysBetween(d, sign.date) <= 7, due: sign.date });
  }

  // Your players: renewals in December, the portal in January. Before then it's a watch list.
  const keep = S.retentionView();
  if (keep && !done) {
    const rows = keep.rows.filter((r) => !r.watch.leaving);
    const shopping = rows.filter((r) => (r.watch.watch === "shopping" || r.watch.watch === "gone") && r.importance <= 40);
    if (keep.talks_open) {
      const pending = rows.filter((r) => r.talk?.pending).length;
      const open = rows.filter((r) => r.talk && !r.talk.outcome && r.talk.plan?.kind === "needs_you" && !r.talk.offer);
      if (pending) now.push({ key: "pending", text: `Confirm ${plural(pending, "auto-renewal")}`, why: "Or revoke one to send him to the portal.", to: "renewals", due: talksEv?.end_date ?? null });
      if (open.length) now.push({ key: "talks", text: `${plural(open.length, "player")} in renewal talks need${open.length === 1 ? "s" : ""} your decision`, to: "renewals", urgent: true, due: talksEv?.end_date ?? null });
      now.push({ key: "talks-close", text: "Renewal talks close", why: `The portal opens ${portalEv ? short(portalEv.date) : "Jan 2"}; anyone without a deal can leave then.`, to: "retention", due: talksEv?.end_date ?? null });
    } else if (keep.portal_open) {
      now.push({ key: "portal", text: "The transfer portal is open", why: "Bid for players to fill your needs.", to: "portal", urgent: true, due: portalEv?.end_date ?? null });
    }
    const names = shopping.slice(0, 3).map((r) => `${r.pos} ${r.name}`).join(", ");
    if (shopping.length) {
      const text = `${plural(shopping.length, "key player")} ${shopping.length === 1 ? "is" : "are"} shopping: ${names}`;
      if (phase === "preseason" || phase === "season") {
        // He can't go anywhere until January: a heads-up, not a task.
        watch.push({ key: "shopping", text, why: `They can't leave until the portal opens ${portalEv ? short(portalEv.date) : "in January"}. Playing time, winning and a talk can change their minds before then.`, to: "retention", due: portalEv?.date ?? null });
      } else if (phase === "stretch" || phase === "december") {
        now.push({ key: "shopping", text, why: keep.talks_open ? "Get them signed before talks close." : `Renewal talks open ${talksEv ? short(talksEv.date) : "in December"}. Talk with them now to learn what they want.`, to: "retention", due: keep.talks_open ? talksEv?.end_date ?? null : talksEv?.date ?? null });
      }
    }
    // A promise to start that's about to break (it's judged at the fourth game).
    const played = s.games.filter((g) => g.kind === "regular" && g.status === "final" && (g.home_id === me || g.away_id === me)).length;
    const fourth = s.games.filter((g) => g.kind === "regular" && (g.home_id === me || g.away_id === me)).map((g) => g.date).sort()[3] ?? null;
    if (played < 4) {
      const broken = rows.filter((r) => s.promises?.[r.pid]?.year === s.year && !s.promises![r.pid].broken && !r.starter);
      if (broken.length) now.push({ key: "promises", text: `${plural(broken.length, "promised starter")} ${broken.length === 1 ? "isn't" : "aren't"} starting: ${broken.slice(0, 3).map((r) => `${r.pos} ${r.name}`).join(", ")}`,
        why: "The promise breaks if he isn't starting by your fourth game.", to: `depth/${me}`, urgent: played === 3, due: fourth });
    }
  }

  // Redshirts close to their four games.
  if (!done && (phase === "season" || phase === "stretch")) {
    const near = (s.redshirts ?? []).filter((pid) => (s.player_stats?.[pid]?.gp ?? 0) === 3);
    if (near.length) watch.push({ key: "redshirt-3", text: `${plural(near.length, "redshirt")} ${near.length === 1 ? "has" : "have"} played 3 of 4 games`, why: "One more appearance and he sits the rest of the year (or burns it if you take him off the list).", to: `depth/${me}`, due: next?.date ?? null });
  }

  const declared = (s.declared ?? []).filter((pid) => S.playerById.get(pid)?.team_id === me);
  if (declared.length && (phase === "portal" || phase === "signing")) watch.push({ key: "declared", text: `${plural(declared.length, "player")} declared for the NFL draft`, why: "Plan their spots in your class and the portal.", to: "draft", due: ev("nfl_draft")?.date ?? null });

  // Most pressing first: deadlines, then whatever is due soonest.
  const byDue = (a: AgendaItem, b: AgendaItem) => (a.due ?? "9999") < (b.due ?? "9999") ? -1 : (a.due ?? "9999") > (b.due ?? "9999") ? 1 : 0;
  now.sort((a, b) => Number(!!b.urgent) - Number(!!a.urgent) || byDue(a, b));
  watch.sort(byDue);

  const ahead: Agenda["ahead"] = [];
  for (const e of s.events) {
    const a = AHEAD[e.type];
    if (!a || !e.active || e.status === "done" || e.date <= d) continue;
    ahead.push({ date: e.date, end: e.end_date, label: e.label, what: a.what, to: a.to(me) });
    if (ahead.length >= 4) break;
  }
  return { phase, ...PHASES[phase], now, watch, ahead };
}

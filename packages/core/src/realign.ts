import { INDEPENDENT, PCSA_CAP, type ConferenceDef } from "./conferences.ts";
import { mixSeed } from "./hash.ts";
import { miles } from "./valuation.ts";
import type { Team } from "./types.ts";
import { INDEPENDENT_HIT } from "./brand.ts";

/**
 * Conference realignment between seasons.
 *
 *  market:    the default. Every school has a media score (brand, fan base, recent winning, playoff
 *             trips). Each conference's TV deal pays every member the same, grows a few percent a year and
 *             runs six to eight years; when it renews, the payout moves with how strong the membership is.
 *             A conference whose deal is up within two years, that just lost schools or that is short of
 *             eight invites schools that would lift its average (so its payout), nearer ones first. A school
 *             says yes when the raise beats its exit fee (your school asks you first). Moves are announced a
 *             year before they take effect, and the exit fee is paid in the school's last season. A
 *             conference under eight schools has two seasons to rebuild before it folds (one under four
 *             folds at once), and its schools go to conferences of the same tier or lower. A school whose
 *             brand is worth far more alone than its conference pays can go independent, rarely, and its
 *             standing takes a hit. And now and then a new conference forms: a huge conference splits, or the
 *             best Group of Six schools in a region break away to build a stronger one.
 *  promotion: promotion and relegation. Every season the worst school over two seasons in each power
 *             conference swaps places with the best Group of Six school.
 *  fixed:     conferences never change on their own.
 * Commissioner mode (a separate setting) lets the user rewrite the conferences in the offseason.
 */
export type RealignMode = "market" | "promotion" | "fixed";

export interface Deal {
  /** Dollars a year to each member this season, and the last season it covers. */
  per_school: number;
  expires: number;
  /** The membership's average media score when it was signed. */
  signed_score: number;
}

export type MoveReason = "invite" | "collapse" | "promotion" | "relegation" | "commissioner" | "independent" | "split" | "breakaway";

export interface Move {
  team_id: number; from: string; to: string;
  /** The season it was announced after, and the first season played in the new conference. */
  announced: number; effective: number;
  /** Exit fee owed to the old conference (dollars). */
  fee: number;
  reason: MoveReason;
}

/** A move waiting on your answer (an invitation for your school, or the AD's case for going independent): it lapses at the next winter. */
export interface Offer extends Move {
  /** What the school earns from TV now and would earn after the move (dollars a year). */
  pay_now: number; pay_then: number;
}

/** A conference being formed: it plays its first season in `effective`. */
export interface Forming { name: string; tier: "power" | "group"; effective: number; deal: Deal; from: string[]; reason: "split" | "breakaway" }

export interface RealignState {
  deals: Record<string, Deal>;
  /** Independents' own TV deals, by team id. */
  solo?: Record<string, Deal>;
  pending: Move[];
  history: Move[];
  /**
   * log(payout) = a + b * average media score, fit to the real 2026 conferences, in `year` dollars; a
   * school's own deal runs through `solo` (the biggest independent's score and deal at the start).
   */
  fit: { a: number; b: number; year?: number; solo?: { score: number; pay: number } };
  /** Conferences under eight schools: the first season they played short. */
  short?: Record<string, number>;
  /** Moves waiting on your answer. */
  offers?: Offer[];
  /** Conferences forming, and the season the last one was announced. */
  forming?: Forming[];
  formed?: number;
}

/** A conference needs this many schools to keep its deal and automatic bid; under it, it has `GRACE` seasons to rebuild. */
export const MIN_MEMBERS = 8;
export const GRACE = 2;
/** Under this many a conference can't play a schedule and folds at once; still under `FOLD_AFTER` when its grace runs out, it folds then. */
export const FOLD_NOW = 4;
export const FOLD_AFTER = 6;
/** A conference's biggest size: the Act's cap with it on, a looser one without. */
export const capFor = (pcsa: boolean) => (pcsa ? PCSA_CAP : 24);
/** How much TV deals grow a year (real deals carry escalators of about 3-5%). */
export const DEAL_GROWTH = 0.03;
/** A conference paying each school this much or more (2026 dollars) plays as a power conference, and one paying under the floor drops out. */
export const POWER_AT = 15_000_000;
const POWER_FLOOR = 10_000_000;
/**
 * What a school is worth on its own TV deal: through the biggest independent's real deal (Notre Dame's), and
 * at the low end about what Group of Five independents got ($1.5M at a media score of 1, UMass and New
 * Mexico State's deals). Above the anchor it rises slowly (a brand alone sells only its own games, and
 * nobody but Notre Dame has shown a network will pay much more), below it steeply.
 */
export const SOLO_LOW = { score: 1.0, pay: 1_500_000 };
export const SOLO_B_TOP = 0.6;
/** What a conference gives beyond money (a path to the playoff, a full schedule, a home for every other sport), a year, 2026 dollars. */
export const CONF_VALUE = { power: 15_000_000, group: 8_000_000 };
/** The raise a school wants before it goes independent, and before it joins a conference that doesn't exist yet. */
const INDEPENDENT_NEED = 1.5, NEW_NEED = 1.4, BREAKAWAY_NEED = 2.5, BREAKAWAY_MILES = 900;
/** A conference this big can split; a split or breakaway happens at most once every this many seasons, and only with this chance a window. */
const SPLIT_AT = 20, SPLIT_MAX = 1.6, NEW_EVERY = 6, SPLIT_CHANCE = 0.25, BREAKAWAY_CHANCE = 0.1;

/** Real deals' last seasons (approximate, 2025 reporting). */
const EXPIRES: Record<string, number> = {
  "Big Ten": 2029, SEC: 2033, ACC: 2035, "Big 12": 2030, "Pac-12": 2031, "American Athletic": 2031,
  "Mountain West": 2031, "Sun Belt": 2031, "Mid-American": 2026, "Conference USA": 2028,
};
/** Independents' real deals' last seasons (Notre Dame's NBC deal runs through 2029). */
const SOLO_EXPIRES: Record<string, number> = { "Notre Dame": 2029 };

/** The playoff contract's yearly share by conference from 2026 (dollars a school): what the Big Ten and SEC, the ACC and the Big 12 each get, the Group of Six's 9% split, and Notre Dame's. */
export const CFP_SHARE: Record<string, number> = { "Big Ten": 21_500_000, SEC: 21_500_000, ACC: 13_500_000, "Big 12": 12_000_000 };
const CFP_GROUP = 1_800_000, CFP_INDEPENDENT_POWER = 12_000_000, CFP_INDEPENDENT = 400_000;

/**
 * A school's yearly share of the playoff contract: its conference's real share, or for a conference that
 * isn't one of the four (or has changed tier) about half its TV payout as a power conference, the Group
 * of Six's even split otherwise; an independent with a power deal gets what Notre Dame gets.
 */
export function cfpShare(conf: { name: string; tier: string } | null, pay: number, year: number): number {
  const g = Math.pow(1 + DEAL_GROWTH, Math.max(0, year - 2026));
  if (!conf || conf.tier === "independent") return Math.round((pay >= POWER_AT * g ? CFP_INDEPENDENT_POWER : CFP_INDEPENDENT) * g / 10_000) * 10_000;
  if (conf.tier === "group") return Math.round(CFP_GROUP * g / 10_000) * 10_000;
  return Math.round((CFP_SHARE[conf.name] ?? Math.min(22_000_000 * g, Math.max(10_000_000 * g, 0.5 * pay))) * (CFP_SHARE[conf.name] ? g : 1) / 10_000) * 10_000;
}

export interface SchoolInputs {
  /** Average home crowd. */
  fans: number;
  /** Winning percentage over the last three seasons. */
  win: number;
  /** Playoff trips in the last three seasons. */
  berths: number;
}

/** A school's media score: brand most, then fan base, recent winning and playoff runs. Roughly 0.5 (small Group of Six) to 3 (blue bloods). */
export function mediaScore(t: Pick<Team, "prestige">, x: SchoolInputs): number {
  return 1.6 * (t.prestige / 100) + 0.8 * Math.log10(Math.max(5_000, x.fans) / 20_000) + 1.0 * x.win + 0.25 * Math.min(3, x.berths);
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const cycle = (seed: number, name: string, year: number) => 6 + (mixSeed(seed, "deal", name, year) % 3);
const r10k = (x: number) => Math.round(x / 10_000) * 10_000;
const chance = (seed: number, ...parts: (number | string)[]) => (mixSeed(seed, ...parts) % 100_000) / 100_000;
/** Dollars in `year` for a 2026 amount. */
const grown = (x: number, year: number, from = 2026) => x * Math.pow(1 + DEAL_GROWTH, year - from);

/** What the fit says a membership with this average score is worth a school in `year`. */
export function fitPay(st: RealignState, score: number, year: number): number {
  return r10k(grown(Math.exp(st.fit.a + st.fit.b * score), year, st.fit.year ?? 2026));
}
/** What a school with this score is worth on its own in `year`. */
export function soloPay(st: RealignState, score: number, year: number): number {
  const top = st.fit.solo ?? { score: 3, pay: 55_000_000 };
  const bLow = Math.log(top.pay / SOLO_LOW.pay) / Math.max(0.5, top.score - SOLO_LOW.score);
  const x = top.pay * Math.exp((score >= top.score ? SOLO_B_TOP : bLow) * (score - top.score));
  return r10k(Math.max(500_000, grown(x, year, st.fit.year ?? 2026)));
}

/**
 * Deals for a league's conferences at the start: real payouts for real conferences (by name, from
 * `media`), and for any others the payout the fit gives their membership. Custom conferences sign a
 * new deal now. Independents keep their own deals (`solo`, by school), and the own-deal curve is anchored
 * on the biggest of them.
 */
export function startDeals(confs: ConferenceDef[], score: Map<number, number>, media: Record<string, number>, year: number, seed: number,
  teams: Pick<Team, "id" | "school">[] = [], solo: Record<string, number> = {}): RealignState {
  const pts = confs.filter((c) => c.tier !== "independent" && media[c.name] != null && c.members.length)
    .map((c) => ({ x: avg(c.members.map((m) => score.get(m) ?? 0)), y: Math.log(media[c.name]) }));
  // Least squares; a flat fit falls back to doubling the payout per point of score.
  const mx = avg(pts.map((p) => p.x)), my = avg(pts.map((p) => p.y));
  const sxx = pts.reduce((s, p) => s + (p.x - mx) ** 2, 0), sxy = pts.reduce((s, p) => s + (p.x - mx) * (p.y - my), 0);
  const b = sxx > 0 && pts.length >= 3 ? sxy / sxx : Math.LN2;
  const fit: RealignState["fit"] = { a: my - b * mx, b, year };
  const deals: Record<string, Deal> = {};
  for (const c of confs) {
    if (c.tier === "independent") continue;
    const s = avg(c.members.map((m) => score.get(m) ?? 0));
    deals[c.name] = { per_school: Math.round(media[c.name] ?? Math.exp(fit.a + fit.b * s)), expires: EXPIRES[c.name] ?? year + cycle(seed, c.name, year) - 1, signed_score: s };
  }
  // The own-deal curve goes through the biggest independent's real deal.
  const ind = confs.filter((c) => c.tier === "independent").flatMap((c) => c.members);
  const byId = new Map(teams.map((t) => [t.id, t]));
  const anchor = ind.map((id) => ({ id, pay: solo[byId.get(id)?.school ?? ""] })).filter((x) => x.pay).sort((x, y) => y.pay - x.pay)[0];
  if (anchor) fit.solo = { score: score.get(anchor.id) ?? 3, pay: anchor.pay };
  const st: RealignState = { deals, pending: [], history: [], fit, solo: {}, short: {}, offers: [], forming: [] };
  for (const id of ind) {
    const s = score.get(id) ?? 0, school = byId.get(id)?.school ?? "";
    st.solo![id] = { per_school: Math.round(solo[school] ?? soloPay(st, s, year)), expires: SOLO_EXPIRES[school] ?? year + cycle(seed, school, year) - 1, signed_score: s };
  }
  return st;
}

export interface RealignInputs {
  /** The season just played, its conferences and teams as placed in them. */
  year: number;
  conferences: ConferenceDef[];
  teams: Team[];
  state: RealignState;
  score: Map<number, number>;
  mode: RealignMode;
  pcsa: boolean;
  seed: number;
  /** Two seasons' winning percentage (promotion and relegation), by team. */
  form: Map<number, number>;
  /** The user's school: it moves only when you say so. */
  user?: number | null;
}

export interface RealignResult {
  conferences: ConferenceDef[];
  state: RealignState;
  /** Headlines for the news: [headline, body, team ids]. */
  news: [string, string, number[]][];
  /** Names of conferences that folded (their bowl tie-ins go away). */
  folded: string[];
  /** New conferences and the conference whose bowl tie-ins each takes over: [new, parent]. */
  inherit: [string, string][];
  /** Exit fees: what a leaving school pays (and its old conference's members receive), by fiscal year. */
  charges: { team_id: number; year: number; label: string; amount: number }[];
  /** One-time hits to a school's standing (going independent). */
  hits: { team_id: number; amount: number; why: string }[];
}

/** New conferences' names, by where they are (the first not taken is used). */
const NAMES = {
  west: ["Pacific Western Conference", "Mountain Pacific Alliance", "Western Football Alliance"],
  south: ["Southern Football Alliance", "Gulf Coast Conference", "Sun Coast Alliance"],
  east: ["Atlantic Football Alliance", "Eastern Seaboard Conference", "Colonial Football League"],
  north: ["Great Lakes Alliance", "Heartland Conference", "Midlands Football League"],
  national: ["National Football Alliance", "Premier Football Conference", "American Football League of Colleges"],
};

/** Conferences for the season after `year`: moves taking effect, folds, deal renewals, invitations, independence and new conferences. */
export function realign(x: RealignInputs): RealignResult {
  const ny = x.year + 1;
  let confs: ConferenceDef[] = structuredClone(x.conferences);
  const st: RealignState = structuredClone(x.state);
  st.solo ??= {}; st.short ??= {}; st.offers ??= []; st.forming ??= [];
  const news: RealignResult["news"] = [], charges: RealignResult["charges"] = [], hits: RealignResult["hits"] = [], inherit: RealignResult["inherit"] = [];
  const byId = new Map(x.teams.map((t) => [t.id, t]));
  const name = (id: number) => byId.get(id)?.school ?? String(id);
  const confOf = (id: number) => confs.find((c) => c.members.includes(id));
  const scoreOf = (ids: number[]) => avg(ids.map((m) => x.score.get(m) ?? 0));
  const at = (ids: number[]) => {
    const ps = ids.map((m) => byId.get(m)?.venue).filter((v) => v?.lat != null && v?.lon != null) as { lat: number; lon: number }[];
    return ps.length ? { lat: avg(ps.map((p) => p.lat)), lon: avg(ps.map((p) => p.lon)) } : null;
  };
  const dist = (id: number, ids: number[]) => {
    const v = byId.get(id)?.venue, ctr = at(ids);
    return v?.lat != null && v?.lon != null && ctr ? miles({ lat: v.lat, lon: v.lon }, ctr) : 1000;
  };
  const indep = () => confs.find((c) => c.tier === "independent");
  const g = (amount: number) => grown(amount, ny);
  const lost = new Set<string>();
  const move = (m: Move) => {
    const from = confs.find((c) => c.name === m.from) ?? (m.from === INDEPENDENT ? indep() : undefined), to = confs.find((c) => c.name === m.to);
    if (!to || !from?.members.includes(m.team_id)) return false;
    from.members = from.members.filter((t) => t !== m.team_id);
    from.divisions = null;
    to.members.push(m.team_id);
    to.divisions = null;
    if (from.tier !== "independent") lost.add(from.name);
    if (to.tier === "independent") st.solo![m.team_id] = { per_school: soloPay(st, x.score.get(m.team_id) ?? 0, ny), expires: ny + cycle(x.seed, name(m.team_id), ny) - 1, signed_score: x.score.get(m.team_id) ?? 0 };
    else delete st.solo![m.team_id];
    st.history.push(m);
    return true;
  };
  /** What a school earns from TV where it is now. */
  const pay = (id: number) => { const c = confOf(id); return !c || c.tier === "independent" ? st.solo![id]?.per_school ?? 1_000_000 : st.deals[c.name]?.per_school ?? 0; };
  /** The exit fee for leaving after the season `ny` (two years' payout mid-deal, half a year when the deal is about to end, nothing for an independent). */
  const feeFor = (id: number, leaving: number) => {
    const c = confOf(id), d = c && c.tier !== "independent" ? st.deals[c.name] : null;
    return d ? r10k(d.per_school * (d.expires - leaving >= 2 ? 2 : 0.5)) : 0;
  };
  /** Announce a move: pending, its exit fee charged in the school's last season, the old conference's schools paid. */
  const announce = (m: Move) => {
    st.pending.push(m);
    if (!m.fee) return;
    const year = m.effective - 1;
    charges.push({ team_id: m.team_id, year, label: `Exit fee to the ${m.from}`, amount: m.fee });
    const old = confs.find((c) => c.name === m.from);
    const rest = (old?.members ?? []).filter((t) => t !== m.team_id && !st.pending.some((p) => p.team_id === t && p.from === m.from && p !== m));
    for (const t of rest) charges.push({ team_id: t, year, label: `${name(m.team_id)}'s exit fee (your share)`, amount: -r10k(m.fee / rest.length) });
  };
  const fixGames = () => { for (const c of confs) if (c.tier !== "independent") c.conf_games = Math.min(c.conf_games, Math.max(0, c.members.length - 1)); };
  const moving = () => new Set([...st.pending.map((p) => p.team_id), ...st.offers!.map((o) => o.team_id)]);
  const recent = new Set(st.history.filter((h) => h.effective > ny - 4).map((h) => h.team_id));
  const isUser = (id: number) => x.user != null && id === x.user;
  const offer = (m: Move, now: number, then: number, head: string, body: string) => {
    st.offers!.push({ ...m, pay_now: now, pay_then: then });
    news.push([head, body, [m.team_id]]);
  };

  // 0. Offers you didn't answer lapse.
  st.offers = st.offers!.filter((o) => o.effective > ny);

  // 1. New conferences start, and announced moves take effect.
  for (const f of st.forming!.filter((k) => k.effective === ny)) {
    if (confs.some((c) => c.name === f.name)) continue;
    confs.push({ name: f.name, tier: f.tier, members: [], divisions: null, title_game: true, conf_games: 8, cfp_bids: 0 });
    st.deals[f.name] = f.deal;
    const parent = [...new Set(f.from)].sort((a, b) => f.from.filter((n) => n === b).length - f.from.filter((n) => n === a).length || (a < b ? -1 : 1))[0];
    if (parent) inherit.push([f.name, parent]);
  }
  st.forming = st.forming!.filter((k) => k.effective > ny);
  for (const m of st.pending.filter((p) => p.effective === ny)) {
    if (move(m)) news.push(m.to === INDEPENDENT ? [`${name(m.team_id)} goes independent`, `${name(m.team_id)} plays its first season as an independent in ${ny}, on its own TV deal of ${money(st.solo![m.team_id]?.per_school ?? 0)} a year.`, [m.team_id]]
      : [`${name(m.team_id)} joins the ${m.to}`, `${name(m.team_id)} plays its first ${m.to} season in ${ny}, leaving the ${m.from}${m.fee ? ` (exit fee ${money(m.fee)})` : ""}.`, [m.team_id]]);
  }
  st.pending = st.pending.filter((p) => p.effective > ny);
  // A new conference that ended up too small never starts: its schools stay where they would have been.
  for (const c of [...confs]) if (c.members.length === 0 && c.tier !== "independent") { confs = confs.filter((k) => k !== c); delete st.deals[c.name]; }

  // 2. Promotion and relegation.
  if (x.mode === "promotion") {
    const form = (id: number) => (x.form.get(id) ?? 0) + 0.001 * (x.score.get(id) ?? 0);
    const taken = new Set<number>();
    const groups = confs.filter((c) => c.tier === "group");
    const best = groups.flatMap((c) => c.members).sort((a, b) => form(b) - form(a) || a - b);
    for (const c of confs.filter((k) => k.tier === "power").sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const down = [...c.members].sort((a, b) => form(a) - form(b) || a - b)[0];
      const up = best.find((t) => !taken.has(t));
      if (down == null || up == null || form(up) <= form(down)) continue;
      taken.add(up);
      const home = confOf(up)!.name;
      move({ team_id: up, from: home, to: c.name, announced: x.year, effective: ny, fee: 0, reason: "promotion" });
      move({ team_id: down, from: c.name, to: home, announced: x.year, effective: ny, fee: 0, reason: "relegation" });
      news.push([`${name(up)} is promoted to the ${c.name}; ${name(down)} goes down`,
        `${name(up)} earned its place with the best record outside the power conferences; ${name(down)} finished last in the ${c.name} over two seasons and drops to the ${home}.`, [up, down]]);
    }
  }

  // 3. A conference short of eight keeps inviting schools; one still under six after two seasons (or under four now) folds, and its schools go to the nearest conference of the same tier or lower with room.
  const folded: string[] = [];
  const cap = capFor(x.pcsa);
  const rank = (tier: string) => (tier === "power" ? 0 : 1);
  for (const c of [...confs]) {
    if (c.tier === "independent") continue;
    if (c.members.length >= MIN_MEMBERS) { delete st.short![c.name]; continue; }
    const first = st.short![c.name] ??= ny;
    if (first === ny && c.members.length >= FOLD_NOW) news.push([`The ${c.name} is down to ${c.members.length} schools`, `It is recruiting new members; if it is still under ${FOLD_AFTER} by ${ny + GRACE} it folds.`, c.members]);
    if (c.members.length >= FOLD_NOW && (ny - first < GRACE || c.members.length >= FOLD_AFTER)) continue;
    folded.push(c.name);
    confs = confs.filter((k) => k !== c);
    delete st.deals[c.name];
    delete st.short![c.name];
    for (const id of [...c.members]) {
      const options = confs.filter((k) => k.tier !== "independent" && rank(k.tier) >= rank(c.tier) && k.members.length < cap);
      const to = options.sort((a, b) => dist(id, a.members) - dist(id, b.members))[0] ?? indep();
      if (!to) continue;
      to.members.push(id);
      to.divisions = null;
      if (to.tier === "independent") st.solo![id] = { per_school: soloPay(st, x.score.get(id) ?? 0, ny), expires: ny + 5, signed_score: x.score.get(id) ?? 0 };
      st.history.push({ team_id: id, from: c.name, to: to.name, announced: x.year, effective: ny, fee: 0, reason: "collapse" });
    }
    st.pending = st.pending.filter((p) => p.to !== c.name && p.from !== c.name);
    st.offers = st.offers!.filter((p) => p.to !== c.name && p.from !== c.name);
    news.push([`The ${c.name} folds`, `Still at ${c.members.length} schools, the ${c.name} loses its TV deal and its automatic bid. Its schools land in new conferences for ${ny}.`, c.members]);
  }

  // 4. Deals grow every year; the ones that ran out renew at what the membership is worth now, and payouts decide each conference's tier.
  for (const c of confs) {
    if (c.tier === "independent") continue;
    const d = st.deals[c.name];
    const s = scoreOf(c.members);
    if (!d) { st.deals[c.name] = { per_school: fitPay(st, s, ny), expires: ny + cycle(x.seed, c.name, ny) - 1, signed_score: s }; continue; }
    if (d.expires > x.year) { d.per_school = r10k(d.per_school * (1 + DEAL_GROWTH)); continue; }
    const per = r10k(d.per_school * (1 + DEAL_GROWTH) * Math.exp(st.fit.b * (s - d.signed_score)));
    news.push([`The ${c.name} signs a new TV deal`, `${money(per)} a school a year through ${ny + cycle(x.seed, c.name, ny) - 1} (was ${money(d.per_school)}).`, []]);
    st.deals[c.name] = { per_school: per, expires: ny + cycle(x.seed, c.name, ny) - 1, signed_score: s };
    const tier = per >= g(POWER_AT) ? "power" : per < g(POWER_FLOOR) ? "group" : c.tier;
    if (tier !== c.tier) news.push([tier === "power" ? `The ${c.name} joins the power conferences` : `The ${c.name} drops out of the power conferences`, "", []]);
    c.tier = tier;
  }
  // Independents' own deals grow and renew the same way, at what the school is worth alone (soloPay is the price of a new one).
  for (const [k, d] of Object.entries(st.solo!)) {
    const id = Number(k);
    if (confOf(id)?.tier !== "independent") { delete st.solo![k]; continue; }
    if (d.expires > x.year) { d.per_school = r10k(d.per_school * (1 + DEAL_GROWTH)); continue; }
    // Like a conference's: the old deal, grown, moved by how the school's score changed since it signed (a network keeps paying for a brand through a dip).
    const per = r10k(Math.max(500_000, d.per_school * (1 + DEAL_GROWTH) * Math.exp(SOLO_B_TOP * ((x.score.get(id) ?? 0) - d.signed_score))));
    st.solo![k] = { per_school: per, expires: ny + cycle(x.seed, name(id), ny) - 1, signed_score: x.score.get(id) ?? 0 };
    news.push([`${name(id)} signs a new TV deal`, `${money(per)} a year on its own through ${st.solo![k].expires} (was ${money(d.per_school)}).`, [id]]);
  }

  if (x.mode === "market") {
    // 5. Invitations: conferences renewing soon, replacing schools they lost, or short of eight.
    const open = confs.filter((c) => c.tier !== "independent" && st.deals[c.name] && (st.deals[c.name].expires <= ny + 1 || lost.has(c.name) || st.short![c.name] != null))
      .sort((a, b) => st.deals[b.name].per_school - st.deals[a.name].per_school || (a.name < b.name ? -1 : 1));
    for (const c of open) {
      const d = st.deals[c.name];
      const room = cap - c.members.length - st.pending.filter((p) => p.to === c.name).length + st.pending.filter((p) => p.from === c.name).length;
      if (room <= 0) continue;
      // A school has to lift the membership's average (more so the bigger the conference already is) and be worth the travel; a conference fighting to survive takes what it can get.
      const size = c.members.length + st.pending.filter((p) => p.to === c.name).length - st.pending.filter((p) => p.from === c.name).length;
      const shortOf = Math.max(0, MIN_MEMBERS - size);
      const bar = scoreOf(c.members) + (shortOf ? -0.15 : 0.05) + 0.05 * Math.max(0, size - 16);
      const busy = moving();
      const cands = x.teams.filter((t) => t.level === "fbs" && !c.members.includes(t.id) && !busy.has(t.id) && !recent.has(t.id) && pay(t.id) < d.per_school)
        .map((t) => ({ t, s: x.score.get(t.id) ?? 0, mi: dist(t.id, c.members) }))
        .filter((k) => k.s >= bar + 0.15 * (k.mi / 1000))
        .sort((a, b) => b.s - a.s || a.t.id - b.t.id);
      let invited = 0;
      for (const k of cands) {
        if (invited >= Math.min(Math.max(2, shortOf), room)) break;
        const cur = confOf(k.t.id);
        const ind = !cur || cur.tier === "independent";
        const now = pay(k.t.id);
        const fee = feeFor(k.t.id, ny);
        const years = Math.max(1, d.expires - ny);
        // Independents and power schools like where they are; it takes a bigger raise to move them.
        const need = ind ? 1.5 : cur?.tier === "power" ? 1.3 : 1.15;
        if (d.per_school < now * need || (d.per_school - now) * years < fee) continue;
        const m: Move = { team_id: k.t.id, from: cur?.name ?? INDEPENDENT, to: c.name, announced: x.year, effective: ny + 1, fee, reason: "invite" };
        invited++;
        if (isUser(k.t.id)) {
          offer(m, now, d.per_school, `The ${c.name} invites ${k.t.school}`, `The ${c.name} pays ${money(d.per_school)} a school a year against ${money(now)} where ${k.t.school} is now${fee ? `; leaving the ${m.from} costs ${money(fee)}` : ""}. It needs your answer before the ${ny} season ends.`);
          continue;
        }
        announce(m);
        news.push([`${k.t.school} will join the ${c.name} in ${ny + 1}`,
          `The ${c.name} pays ${money(d.per_school)} a school a year against ${money(now)} where ${k.t.school} is now${fee ? `; it owes the ${m.from} ${money(fee)} to leave` : ""}.`, [k.t.id]]);
      }
    }

    // 6. Going independent: a school whose brand alone is worth far more than its conference pays, once its deal is up. Rare: it gives up the conference's playoff path, schedule and home for its other sports, and pays to leave.
    const ind = indep();
    if (ind) {
      const busy = moving();
      for (const c of confs.filter((k) => k.tier !== "independent" && st.deals[k.name] && st.deals[k.name].expires <= ny + 1)) {
        const d = st.deals[c.name];
        for (const id of [...c.members].sort((a, b) => (x.score.get(b) ?? 0) - (x.score.get(a) ?? 0) || a - b)) {
          if (busy.has(id) || recent.has(id)) continue;
          const alone = soloPay(st, x.score.get(id) ?? 0, ny);
          const fee = feeFor(id, ny), years = 6;
          const stay = d.per_school + cfpShare(c, d.per_school, ny);
          const go = alone + cfpShare(null, alone, ny) - fee / years - g(CONF_VALUE[c.tier === "power" ? "power" : "group"]);
          if (go < stay * INDEPENDENT_NEED) continue;
          const m: Move = { team_id: id, from: c.name, to: ind.name, announced: x.year, effective: ny + 1, fee, reason: "independent" };
          if (isUser(id)) { offer(m, d.per_school, alone, `Your athletic director makes the case for going independent`, `${name(id)} could sign its own TV deal at about ${money(alone)} a year against the ${c.name}'s ${money(d.per_school)}, but would owe ${money(fee)} to leave, give up the conference's playoff path and take a hit with the public. It needs your answer before the ${ny} season ends.`); continue; }
          announce(m);
          hits.push({ team_id: id, amount: -INDEPENDENT_HIT, why: "independent" });
          news.push([`${name(id)} will go independent in ${ny + 1}`, `${name(id)} leaves the ${c.name} for its own TV deal, worth about ${money(alone)} a year against the conference's ${money(d.per_school)}${fee ? `, and owes ${money(fee)} to leave` : ""}. Not everyone is happy about it.`, [id]]);
          busy.add(id);
        }
      }
    }

    // 7. New conferences: at most one every few seasons.
    if (ny - (st.formed ?? -99) >= NEW_EVERY) formNew();
  }
  fixGames();
  return { conferences: confs, state: st, news, folded, inherit, charges, hits };

  /** A huge conference splits at its deal's end, or the best Group of Six schools of a region break away. */
  function formNew(): void {
    const taken = new Set([...confs.map((c) => c.name), ...st.forming!.map((f) => f.name)]);
    const nameFor = (ids: number[], national: boolean) => {
      const c = at(ids);
      const region = national || !c ? "national" : c.lon < -104 ? "west" : c.lat < 35.5 ? "south" : c.lon > -82 ? "east" : "north";
      return [...NAMES[region], ...NAMES.national].find((n) => !taken.has(n)) ?? `New Conference ${ny + 1}`;
    };
    const busy = moving();
    const start = (members: number[], from: (id: number) => string, per: number, tier: "power" | "group", reason: "split" | "breakaway", national: boolean, why: string) => {
      const nm = nameFor(members, national), s = scoreOf(members);
      st.forming!.push({ name: nm, tier, effective: ny + 1, deal: { per_school: r10k(per * (1 + DEAL_GROWTH)), expires: ny + cycle(x.seed, nm, ny), signed_score: s }, from: members.map(from), reason });
      for (const id of members) announce({ team_id: id, from: from(id), to: nm, announced: x.year, effective: ny + 1, fee: feeFor(id, ny), reason });
      st.formed = ny;
      news.push([`A new conference: the ${nm}`, `${members.map(name).join(", ")} will play in the ${nm} from ${ny + 1}. ${why}`, members]);
    };
    // A split: a conference of 20 or more at its deal's end; its best half could sign a far richer deal alone.
    for (const c of confs.filter((k) => k.tier !== "independent" && k.members.length >= SPLIT_AT && st.deals[k.name]?.expires <= ny + 1)) {
      const ranked = [...c.members].sort((a, b) => (x.score.get(b) ?? 0) - (x.score.get(a) ?? 0) || a - b);
      const top = ranked.slice(0, Math.ceil(ranked.length / 2)).filter((id) => !busy.has(id) && !isUser(id));
      if (top.length < MIN_MEMBERS + 2) continue;
      // The fit across real conferences doesn't reach that far above them: a best half is worth at most 60% more.
      const d = st.deals[c.name], per = d.per_school * Math.min(SPLIT_MAX, Math.exp(st.fit.b * (scoreOf(top) - scoreOf(c.members))));
      if (per < d.per_school * NEW_NEED || chance(x.seed, "split", c.name, ny) >= SPLIT_CHANCE) continue;
      start(top, () => c.name, per, per >= g(POWER_AT) ? "power" : "group", "split", true,
        `The ${c.name}'s biggest brands are taking their own TV deal, worth about ${money(per)} a school against the ${money(d.per_school)} they share now.`);
      return;
    }
    // A breakaway: the best Group of Six schools within reach of one another, for a deal and a playoff path none of their conferences can offer.
    const groupIds = confs.filter((c) => c.tier === "group").flatMap((c) => c.members).filter((id) => !busy.has(id) && !recent.has(id) && !isUser(id));
    const resid = avg(confs.filter((c) => c.tier === "group" && st.deals[c.name]).map((c) => st.deals[c.name].per_school / fitPay(st, scoreOf(c.members), ny)));
    const best = [...groupIds].sort((a, b) => (x.score.get(b) ?? 0) - (x.score.get(a) ?? 0) || a - b);
    for (const lead of best.slice(0, 6)) {
      const near = best.filter((id) => id === lead || dist(id, [lead]) <= BREAKAWAY_MILES).slice(0, 10);
      if (near.length < MIN_MEMBERS) continue;
      const per = fitPay(st, scoreOf(near), ny) * resid;
      const willing = near.filter((id) => per >= pay(id) * BREAKAWAY_NEED && (per - pay(id)) * 6 >= feeFor(id, ny));
      if (willing.length < MIN_MEMBERS) continue;
      if (chance(x.seed, "breakaway", lead, ny) >= BREAKAWAY_CHANCE) return;
      start(willing, (id) => confOf(id)!.name, per, per >= g(POWER_AT) ? "power" : "group", "breakaway", false,
        `Tired of waiting for a power conference to call, they are building a stronger league with a better shot at the playoff's automatic bid: about ${money(per)} a school a year.`);
      return;
    }
  }
}

/** Accept or turn down a move offered to your school: an accepted one is announced like any other (it takes effect when the offer said). */
export function answerOffer(st: RealignState, confs: ConferenceDef[], teamId: number, accept: boolean): { state: RealignState; move: Offer | null; charges: RealignResult["charges"] } {
  const next = structuredClone(st);
  const o = (next.offers ?? []).find((x) => x.team_id === teamId) ?? null;
  next.offers = (next.offers ?? []).filter((x) => x !== o);
  const charges: RealignResult["charges"] = [];
  if (!o || !accept) return { state: next, move: o, charges };
  const m: Move = { team_id: o.team_id, from: o.from, to: o.to, announced: o.announced, effective: o.effective, fee: o.fee, reason: o.reason };
  next.pending.push(m);
  if (m.fee) {
    const year = m.effective - 1, rest = (confs.find((c) => c.name === m.from)?.members ?? []).filter((t) => t !== m.team_id);
    charges.push({ team_id: m.team_id, year, label: `Exit fee to the ${m.from}`, amount: m.fee });
    for (const t of rest) charges.push({ team_id: t, year, label: "A departing school's exit fee (your share)", amount: -r10k(m.fee / rest.length) });
  }
  return { state: next, move: m as Offer, charges };
}

function money(x: number): string { return x >= 1_000_000 ? `$${(x / 1_000_000).toFixed(1)}M` : `$${Math.round(x / 1000)}K`; }

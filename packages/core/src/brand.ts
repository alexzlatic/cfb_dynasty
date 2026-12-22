import type { Team } from "./types.ts";

/**
 * A program's brand (its prestige) moves with what it does. The seed's prestige is the importer's formula
 * (importer/build_seed.py `add_prestige`): 45% the school's five-season win % and 55% its last five
 * recruiting classes, each as a percentile among FBS schools. Every winter the same formula runs again on
 * the league's own seasons and classes (the real ones fill the window until the league has five of its own),
 * and a school's prestige moves by how much its formula moved since the league started, so the league
 * opens on the real figures and nothing jumps at the first rollover. A brand is sticky: each winter it
 * moves only part of the way toward what the formula says (`SETTLE`, at most `MAX_STEP` points), so one
 * odd season or class barely shows and it takes a run of them to remake a program. Prestige drives poll voters, recruits,
 * transfers, coaching jobs, crowds, donors, budgets and the school's media value, so a program that keeps
 * winning and signing good classes climbs in all of them, and one that slides loses them.
 *
 * On top of the formula, one-time hits to the school's standing (going independent costs it some of the
 * public's goodwill) fade by a quarter a year.
 */
export interface BrandState {
  /** Wins and losses by season and team id: the real seasons before the league, then the league's. */
  records: Record<string, Record<string, [number, number]>>;
  /** Recruiting class points by class year and team id (real 247-style points, then the league's classes). */
  classes: Record<string, Record<string, number>>;
  /** Playoff teams by season. */
  playoff: Record<string, number[]>;
  /** The formula's value for each FBS school when the league started. */
  start: Record<string, number>;
  /** Where each school's brand has settled so far, on the formula's scale (the start until the first rollover). */
  level?: Record<string, number>;
  /** One-time changes in standing, with the season after which they happened. */
  hits: { team_id: number; year: number; amount: number; why: string }[];
}

/** Real seasons before the league: records, recruiting class points (by school name) and playoff fields. */
export interface BrandHistory {
  records: { year: number; team_id: number; w: number; l: number }[];
  classes: { year: number; school: string; points: number }[];
  playoff: { year: number; team_id: number }[];
}

/** How fast a one-time hit fades: what is left of it each year after. */
export const HIT_KEEP = 0.75;
/** What going independent costs a school's standing (prestige points), before it fades. */
export const INDEPENDENT_HIT = 6;
/** How far a brand moves each winter toward what the formula says, and the most it moves in one winter. */
export const SETTLE = 0.3, MAX_STEP = 4;

const pctOf = (vals: number[]) => {
  const n = vals.length;
  return (v: number) => (n > 1 ? vals.filter((x) => x < v).length / (n - 1) : 0.5);
};

/** The league's opening brand history from the real seasons (the five before `year`, and its class). */
export function startBrand(h: BrandHistory | undefined, teams: Team[], year: number): BrandState {
  const records: BrandState["records"] = {}, classes: BrandState["classes"] = {}, playoff: BrandState["playoff"] = {};
  const bySchool = new Map(teams.map((t) => [t.school, t.id]));
  for (const r of h?.records ?? []) if (r.year >= year - 5 && r.year < year) (records[r.year] ??= {})[r.team_id] = [r.w, r.l];
  for (const c of h?.classes ?? []) {
    const id = bySchool.get(c.school);
    if (id != null && c.year >= year - 4 && c.year <= year) (classes[c.year] ??= {})[id] = c.points;
  }
  for (const p of h?.playoff ?? []) if (p.year >= year - 3 && p.year < year) (playoff[p.year] ??= []).push(p.team_id);
  const st: BrandState = { records, classes, playoff, start: {}, hits: [] };
  st.start = formula(st, teams, year);
  return st;
}

/**
 * The importer's prestige formula for the season `year`: five seasons of win % before it and the five
 * classes through it. Classes are ranked within their own year (the real points and the league's are on
 * different scales), then averaged.
 */
export function formula(st: BrandState, teams: Team[], year: number): Record<string, number> {
  const fbs = teams.filter((t) => t.level === "fbs");
  const win = new Map<number, number>();
  for (const t of fbs) {
    let w = 0, g = 0;
    for (let y = year - 5; y < year; y++) { const r = st.records[y]?.[t.id]; if (r) { w += r[0]; g += r[0] + r[1]; } }
    win.set(t.id, g ? w / g : 0.5);
  }
  const rec = new Map<number, number>(fbs.map((t) => [t.id, 0]));
  let years = 0;
  for (let y = year - 4; y <= year; y++) {
    const c = st.classes[y];
    if (!c || !Object.keys(c).length) continue;
    years++;
    const p = pctOf(fbs.map((t) => c[t.id] ?? 0));
    for (const t of fbs) rec.set(t.id, rec.get(t.id)! + p(c[t.id] ?? 0));
  }
  const wp = pctOf([...win.values()]), rp = pctOf([...rec.values()]);
  const out: Record<string, number> = {};
  for (const t of fbs) out[t.id] = Math.round(1000 * (0.45 * wp(win.get(t.id)!) + (years ? 0.55 * rp(rec.get(t.id)!) : 0.55 * 0.5))) / 10;
  return out;
}

/**
 * Every FBS school's prestige for the season `year`: its prestige when the league started, moved by how
 * far its formula has moved since, plus what is left of any one-time hits. FCS schools keep theirs.
 */
export function prestigeFor(st: BrandState, teams: Team[], year: number): Record<string, number> {
  const now = st.level ?? st.start, out: Record<string, number> = {};
  for (const t of teams) {
    if (t.level !== "fbs") continue;
    let p = t.prestige + (now[t.id] ?? 0) - (st.start[t.id] ?? now[t.id] ?? 0);
    for (const h of st.hits) if (h.team_id === t.id && h.year < year) p += h.amount * Math.pow(HIT_KEEP, year - 1 - h.year);
    out[t.id] = Math.round(Math.max(1, Math.min(99.9, p)) * 10) / 10;
  }
  return out;
}

/** Each school's brand a step closer to the formula for the season `year` (run once a winter, after `recordSeason`). */
export function settle(st: BrandState, teams: Team[], year: number): BrandState {
  const target = formula(st, teams, year), was = st.level ?? st.start, level: Record<string, number> = {};
  for (const [id, v] of Object.entries(target)) {
    const from = was[id] ?? st.start[id] ?? v;
    level[id] = Math.round(10 * (from + Math.max(-MAX_STEP, Math.min(MAX_STEP, SETTLE * (v - from))))) / 10;
  }
  return { ...st, level };
}

/** A season's records, playoff field and signing classes into the history (keeping the last six of each). */
export function recordSeason(st: BrandState, year: number, records: Record<string, [number, number]>, playoff: number[], classYear: number, classPts: Record<string, number>): BrandState {
  const keep = <T,>(o: Record<string, T>, from: number) => Object.fromEntries(Object.entries(o).filter(([y]) => Number(y) >= from));
  return {
    ...st,
    records: keep({ ...st.records, [year]: records }, year - 5),
    playoff: keep({ ...st.playoff, [year]: playoff }, year - 5),
    classes: Object.keys(classPts).length ? keep({ ...st.classes, [classYear]: classPts }, classYear - 5) : st.classes,
    hits: st.hits.filter((h) => Math.pow(HIT_KEEP, year - h.year) * Math.abs(h.amount) >= 0.2),
  };
}

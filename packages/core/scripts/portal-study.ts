/**
 * Portal study (analysis only, not part of the game): play a no-user dynasty through several winters and
 * record every portal entrant, every offer, every choice and each school's season, needs and money.
 *
 *   npx tsx packages/core/scripts/portal-study.ts <winters> <league seed> <out.jsonl>
 */
import { appendFileSync, writeFileSync } from "node:fs";
import { loadSeed, Season } from "../src/index.ts";
import { persona, STARTERS, STYLE_MIX, styleOf } from "../src/valuation.ts";
import type { Pos } from "../src/players.ts";
import { YEAR_GAIN } from "../src/rollover.ts";

const winters = Number(process.argv[2] || 5), leagueSeed = Number(process.argv[3] || 7), out = process.argv[4] || "/tmp/portal-study.jsonl";
writeFileSync(out, "");
const seed = loadSeed();
const P4 = new Set(["SEC", "Big Ten", "ACC", "Big 12"]);
const POS: Pos[] = ["QB", "RB", "WR", "TE", "OL", "DE", "DT", "LB", "CB", "S", "K", "P", "LS"];
const ovrNext = (p: any) => p.ovr + YEAR_GAIN[Math.max(0, Math.min(YEAR_GAIN.length - 1, Math.floor(p.years)))] * (p.hidden.potential > p.ovr ? 1 : 0.3);

let season = Season.create(seed, { seed: leagueSeed, settings: { keep_pbp: "none" } as never });
const tierOf = (t: any) => (t.level !== "fbs" ? "fcs" : P4.has(t.conference) || t.school === "Notre Dame" ? "p4" : "g5");

// Every choice a portal player makes: the offers he held, how each scored and what each offered him.
let choices: any[] = [];
function instrument(s: Season) {
  const S = s as any;
  if (process.env.NEEDS_FIRST) {
    // Experiment: schools work their biggest needs first (starting jobs, then the thinnest rooms), instead of position order.
    const needs = S.needsOf.bind(S);
    S.needsOf = (id: number) => {
      const n = needs(id), nx = S.portalBasis().next.get(id);
      const gap = (p: Pos) => { const os = nx?.os[p] ?? []; let t = 0; for (let i = 0; i < STARTERS[p]; i++) t += os[i] ?? 40; return t / STARTERS[p] - (nx?.bar[p] ?? 60); };
      return Object.fromEntries(Object.entries(n).sort(([a, x]: any, [b, y]: any) => (y.starter - x.starter) || gap(a as Pos) - gap(b as Pos)));
    };
  }
  const orig = S.commitTransfer.bind(S);
  S.commitTransfer = (e: any, to: number, date: string, rep: any) => {
    const p = S.playerById.get(e.pid), { next } = S.portalBasis(), o = ovrNext(p);
    const scored: { team_id: number; score: number }[] = S.scoreOffers(e, p);
    const value = Math.max(10_000, S.value(p.id));
    const offers = e.offers.map((off: any) => {
      const nx = next.get(off.team_id), ahead = (nx.os[p.pos] ?? []).filter((x: number) => x > o).length;
      const t = S.team(off.team_id);
      return { team: off.team_id, amount: off.amount, start: ahead < STARTERS[p.pos as Pos] ? 0.9 : ahead === STARTERS[p.pos as Pos] ? 0.4 : 0.1,
        prestige: nx.prestige, win: nx.win, tier: tierOf(t),
        lat: t.venue?.lat, lon: t.venue?.lon, state: t.venue?.state, score: scored.find((x) => x.team_id === off.team_id)?.score };
    });
    orig(e, to, date, rep);
    choices.push({ pid: e.pid, date, picked: to, status: e.status, value, home: p.home, offers });
  };
}
instrument(season);

for (let n = 1; n <= winters; n++) {
  const t0 = Date.now();
  choices = [];
  // Preseason: expectation and polls.
  const pre = new Map(season.teams.map((t) => [t.id, { power: (season.state as any).power?.[t.id] ?? 0, ap: season.rankOf(t.id) }]));
  while (!season.state.portal) season.advanceDay();
  const S = season as any, s = season.state;
  const { tiers, next } = S.portalBasis();
  // Schools as the portal opens: the season, the money and the room at each position.
  const teams = season.teams.map((t) => {
    const o = season.outcome(t.id), nx = next.get(t.id), pool = season.rosterPool(t.id), f = season.fortune(t.id);
    const needs = season.needsOf(t.id);
    const room: Record<string, any> = {};
    for (const pos of POS) {
      const os: number[] = nx?.os[pos] ?? [];
      const top = os.slice(0, STARTERS[pos]);
      room[pos] = { n: os.length, top: top.length ? top.reduce((a, b) => a + b, 0) / STARTERS[pos] : 0, tierBar: tiers[nx?.tier ?? 2].bar[pos], need: needs[pos] ?? null };
    }
    return {
      id: t.id, school: t.school, conf: t.conference, tier: tierOf(t), style: styleOf(seed.styles, t.id), prestige: nx?.prestige ?? t.prestige,
      wins: o.wins, losses: o.losses, exp: o.exp, cfp: o.cfp, title: o.title, power: pre.get(t.id)?.power, ap_pre: pre.get(t.id)?.ap ?? null, ap_post: season.rankOf(t.id),
      fortune: f, pool: pool ? { total: pool.total, signed: pool.signed } : null, payroll: season.payroll(t.id),
      next_budget: nx?.budget ?? 0, transfer_budget: S.transferShare(t) * (nx?.budget ?? 0), roster: season.roster(t.id).length, room,
    };
  });
  // Everyone's pay now (for portal pay against players who stayed).
  const pay = season.teams.flatMap((t) => season.roster(t.id).map((p) => ({ pid: p.id, team: t.id, pos: p.pos, ovr: p.ovr, years: p.years, value: season.value(p.id), pay: season.pay(p.id) })));
  const year = s.year;
  const snap = new Map(s.portal!.entries.map((e) => {
    const p = S.playerById.get(e.pid), w = persona(s.seed, e.pid);
    return [e.pid, { pid: e.pid, pos: p.pos, ovr: p.ovr, o_next: ovrNext(p), years: p.years, stars: p.stars, value: season.value(p.id), pay_now: season.pay(p.id),
      from: e.from, entered: e.entered, reasons: e.reasons, ask: e.ask, persona: w, costs_season: season.transferCosts(p.id), fit: S.hiddenOf(p).fit,
      stay: Math.round(S.nextPay(p) * (e.from === s.user_team_id ? 1 : STYLE_MIX[styleOf(seed.styles, e.from)].retain)) }];
  }));
  while (!season.done) season.advanceDay();
  const entries = s.portal!.entries.map((e) => ({ ...snap.get(e.pid), status: e.status, to: e.to ?? null, committed: e.committed ?? null, offers: e.offers.map((o) => ({ team: o.team_id, amount: o.amount, date: o.date })) }));
  appendFileSync(out, JSON.stringify({ winter: year, seed: leagueSeed, pcsa: s.settings.pcsa, hard_cap_next: season.hardCap(year + 1), law_on: season.lawOn(), teams, entries, choices, pay }) + "\n");
  console.log(`winter ${year} done in ${Math.round((Date.now() - t0) / 1000)}s: ${entries.length} entrants`);
  if (n < winters) {
    season = season.nextSeason([]).next;
    instrument(season);
  }
}

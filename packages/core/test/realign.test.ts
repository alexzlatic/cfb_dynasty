import { describe, expect, it } from "vitest";
import { DEAL_GROWTH, GRACE, MAX_STEP, Season, answerOffer, pitchTerms, formula, loadSeed, prestigeFor, realign, recordSeason, runSim, settle, startBrand, type ConferenceDef, type RealignInputs } from "../src/index.ts";

const seed = loadSeed();
const base = Season.create(seed, { seed: 3 });
const id = (school: string) => base.teams.find((t) => t.school === school)!.id;
const inputs = (over: Partial<RealignInputs> = {}): RealignInputs => ({
  year: 2026, conferences: base.state.conferences!, teams: base.teams, state: base.state.realign!, score: base.mediaScores(),
  mode: "market", pcsa: false, seed: 3, form: new Map(), ...over,
});
const confOf = (cs: ConferenceDef[], t: number) => cs.find((c) => c.members.includes(t))?.name;

describe("realignment", () => {
  it("starts every conference on its real TV deal", () => {
    const d = base.state.realign!.deals;
    expect(d["Big Ten"].per_school).toBe(42_000_000);
    expect(d["Sun Belt"].per_school).toBe(2_500_000);
    expect(base.teamById.get(id("Ohio State"))!.media).toBe(42_000_000);
    expect(base.state.realign!.fit.b).toBeGreaterThan(1);
  });

  it("market: Notre Dame stays independent on its own deal, and deals grow a few percent a year", () => {
    let x = inputs();
    for (let y = 2026; y <= 2030; y++) {
      const out = realign({ ...x, year: y });
      x = { ...x, conferences: out.conferences, state: out.state };
    }
    const nd = id("Notre Dame");
    expect(confOf(x.conferences, nd)).toBe("FBS Independents");
    expect(base.state.realign!.solo![nd].per_school).toBe(55_000_000);
    expect(base.teamById.get(nd)!.power).toBe(true);
    // The opening deals were scored on the real seasons, so the first renewal moves with the membership, not by double.
    const r = x.state.deals["Big Ten"].per_school / (42_000_000 * Math.pow(1 + DEAL_GROWTH, 4));
    expect(r).toBeGreaterThan(0.8);
    expect(r).toBeLessThan(1.3);
  });

  it("opening media scores count the real seasons before the league", () => {
    const sc = base.mediaScores();
    // Ohio State's last three real seasons (and playoff trips) put it well above a .500 team with none.
    const osu = base.teamById.get(id("Ohio State"))!;
    expect(sc.get(osu.id)!).toBeGreaterThan(1.6 * osu.prestige / 100 + 0.5 + 0.3);
    expect(base.state.brand!.playoff[2024]).toContain(id("Boise State"));
  });

  it("market: a Group of Six school that keeps winning gets a power invitation", () => {
    const score = new Map(base.mediaScores());
    const boise = id("Boise State");
    score.set(boise, 3.0);
    let x = inputs({ score });
    for (let y = 2026; y <= 2031 && confOf(x.conferences, boise) === "Pac-12"; y++) {
      const out = realign({ ...x, year: y });
      x = { ...x, conferences: out.conferences, state: out.state };
    }
    const to = x.conferences.find((c) => c.members.includes(boise))!;
    expect(to.tier).toBe("power");
    expect(base.teamById.get(boise)!.power).toBe(false);
    const m = x.state.history.find((h) => h.team_id === boise)!;
    expect(m.effective - m.announced).toBe(2);
  });

  it("market: exit fees are charged in the leaving school's last season and shared by the schools it leaves", () => {
    const score = new Map(base.mediaScores());
    const boise = id("Boise State");
    score.set(boise, 3.0);
    let x = inputs({ score });
    const charges: { team_id: number; year: number; amount: number; label: string }[] = [];
    for (let y = 2026; y <= 2031 && !x.state.pending.some((p) => p.team_id === boise); y++) {
      const out = realign({ ...x, year: y });
      charges.push(...out.charges);
      x = { ...x, conferences: out.conferences, state: out.state };
    }
    const m = x.state.pending.find((p) => p.team_id === boise)!;
    expect(m.fee).toBeGreaterThan(0);
    const paid = charges.filter((c) => c.team_id === boise);
    expect(paid).toEqual([expect.objectContaining({ year: m.effective - 1, amount: m.fee })]);
    const shared = charges.filter((c) => c.amount < 0 && c.label.startsWith("Boise State")).reduce((a, c) => a - c.amount, 0);
    expect(Math.abs(shared - m.fee)).toBeLessThan(50_000);
  });

  it("your school's invitation waits for your answer", () => {
    const score = new Map(base.mediaScores());
    const boise = id("Boise State");
    score.set(boise, 3.0);
    let x = inputs({ score, user: boise });
    for (let y = 2026; y <= 2031 && !x.state.offers?.length; y++) {
      const out = realign({ ...x, year: y });
      x = { ...x, conferences: out.conferences, state: out.state };
    }
    const o = x.state.offers![0];
    expect(o).toMatchObject({ team_id: boise, reason: "invite" });
    expect(x.state.pending.some((p) => p.team_id === boise)).toBe(false);
    const yes = answerOffer(x.state, x.conferences, boise, true);
    expect(yes.state.pending.find((p) => p.team_id === boise)).toMatchObject({ to: o.to, effective: o.effective });
    expect(yes.charges.find((c) => c.team_id === boise)?.amount).toBe(o.fee);
    // Unanswered, it lapses at the next winter.
    const later = realign({ ...x, year: o.effective - 1 });
    expect(later.state.offers!.some((p) => p.team_id === boise && p.effective === o.effective)).toBe(false);
  });

  it("going independent is possible but takes a brand far above its conference, and costs standing", () => {
    const score = new Map(base.mediaScores());
    const star = id("BYU");
    let x = inputs();
    for (let y = 2026; y <= 2032; y++) { const out = realign({ ...x, year: y }); expect(out.state.pending.some((p) => p.reason === "independent")).toBe(false); x = { ...x, conferences: out.conferences, state: out.state }; }
    // Nobody in the Big Ten or SEC can outearn its conference alone; a dynasty near the ceiling of the sport in the Big 12 can, once its deal is up.
    score.set(id("Ohio State"), 4.0);
    score.set(star, 3.8);
    // The Big Ten and SEC are full (24 without the Act), so no conference can invite it instead.
    const full = structuredClone(base.state.conferences!);
    for (const [n, from] of [["Big Ten", "Mountain West"], ["SEC", "Sun Belt"]]) {
      const c = full.find((k) => k.name === n)!, g = full.find((k) => k.name === from)!;
      while (c.members.length < 24) c.members.push(g.members.pop()!);
    }
    x = inputs({ score, conferences: full });
    let hit = 0;
    for (let y = 2026; y <= 2030 && !x.state.pending.some((p) => p.team_id === star); y++) {
      const out = realign({ ...x, year: y });
      hit += out.hits.filter((h) => h.team_id === star).reduce((a, h) => a + h.amount, 0);
      x = { ...x, conferences: out.conferences, state: out.state };
    }
    expect(x.state.pending.find((p) => p.team_id === star)).toMatchObject({ reason: "independent", to: "FBS Independents" });
    expect(hit).toBeLessThan(0);
  });

  it("a conference under eight gets two seasons to rebuild before it folds, and its schools stay in their tier", () => {
    const pac = base.state.conferences!.find((c) => c.name === "Pac-12")!;
    const st = structuredClone(base.state.realign!);
    st.pending = [0, 1, 2].map((i) => ({ team_id: pac.members[i], from: "Pac-12", to: "Mountain West", announced: 2025, effective: 2027, fee: 0, reason: "invite" as const }));
    // Fixed mode: nobody is invited, so the conference stays at five.
    let x = inputs({ state: st, mode: "fixed" });
    const out1 = realign({ ...x, year: 2026 });
    expect(out1.folded).toEqual([]);
    expect(out1.state.short!["Pac-12"]).toBe(2027);
    x = { ...x, conferences: out1.conferences, state: out1.state };
    let y = 2027, out = out1;
    for (; y < 2027 + GRACE && !out.folded.length; y++) { out = realign({ ...x, year: y }); x = { ...x, conferences: out.conferences, state: out.state }; }
    expect(out.folded).toEqual(["Pac-12"]);
    for (const m of pac.members.slice(3)) expect(out.conferences.find((c) => c.members.includes(m))!.tier).toBe("group");
    // Six or seven schools is short, not dire: that conference keeps playing.
    const st2 = structuredClone(base.state.realign!);
    st2.pending = [{ team_id: pac.members[0], from: "Pac-12", to: "Mountain West", announced: 2025, effective: 2027, fee: 0, reason: "invite" }];
    let z = inputs({ state: st2, mode: "fixed" });
    for (let yy = 2026; yy <= 2030; yy++) { const o = realign({ ...z, year: yy }); expect(o.folded).toEqual([]); z = { ...z, conferences: o.conferences, state: o.state }; }
  });

  it("a conference down to three schools folds at once and its schools find homes", () => {
    const st = structuredClone(base.state.realign!);
    const pac = base.state.conferences!.find((c) => c.name === "Pac-12")!;
    st.pending = pac.members.slice(0, 5).map((t) => ({ team_id: t, from: "Pac-12", to: "Mountain West", announced: 2025, effective: 2027, fee: 0, reason: "invite" as const }));
    const out = realign(inputs({ state: st }));
    expect(out.folded).toEqual(["Pac-12"]);
    expect(out.conferences.some((c) => c.name === "Pac-12")).toBe(false);
    for (const m of pac.members) expect(confOf(out.conferences, m)).toBeDefined();
    expect(out.news.some((n) => n[0] === "The Pac-12 folds")).toBe(true);
  });

  it("new conferences: a huge conference can split, and the best Group of Six schools of a region can break away", () => {
    // A 20-school Big Ten at the end of its deal, with a wide spread of brands.
    const confs = structuredClone(base.state.conferences!);
    const b1g = confs.find((c) => c.name === "Big Ten")!, b12 = confs.find((c) => c.name === "Big 12")!;
    for (const t of b12.members.slice(0, 2)) { b12.members = b12.members.filter((m) => m !== t); b1g.members.push(t); }
    let split = false;
    for (let sd = 1; sd <= 40 && !split; sd++) {
      const out = realign(inputs({ conferences: confs, seed: sd, year: 2028 }));
      split = !!out.state.forming?.some((f) => f.reason === "split");
      if (split) expect(out.state.pending.filter((p) => p.reason === "split").length).toBeGreaterThanOrEqual(10);
    }
    expect(split).toBe(true);
    // Western Group of Six schools on a hot streak.
    const score = new Map(base.mediaScores());
    for (const c of confs.filter((k) => k.name === "Mountain West" || k.name === "Pac-12")) for (const m of c.members) score.set(m, (score.get(m) ?? 1) + 0.6);
    let found = null as null | { name: string; members: number };
    for (let sd = 1; sd <= 40 && !found; sd++) {
      const out = realign(inputs({ score, seed: sd }));
      const f = out.state.forming?.find((k) => k.reason === "breakaway");
      if (f) found = { name: f.name, members: out.state.pending.filter((p) => p.to === f.name).length };
    }
    expect(found).not.toBeNull();
    expect(found!.members).toBeGreaterThanOrEqual(8);
  });

  it("promotion and relegation: the worst power school swaps with the best Group of Six school", () => {
    const form = new Map(base.teams.map((t) => [t.id, 0.5]));
    const sec = base.state.conferences!.find((c) => c.name === "SEC")!;
    form.set(sec.members[0], 0.1);
    form.set(id("Tulane"), 0.95);
    const out = realign(inputs({ mode: "promotion", form }));
    // Power conferences pick in name order, so the ACC takes the best school; the SEC's last place goes down.
    expect(confOf(out.conferences, id("Tulane"))).toBe("ACC");
    const down = out.state.history.find((m) => m.team_id === sec.members[0])!;
    expect(down).toMatchObject({ from: "SEC", reason: "relegation" });
    expect(out.conferences.find((c) => c.name === down.to)!.tier).toBe("group");
    // One swap per power conference, sizes unchanged.
    expect(out.state.history.filter((m) => m.reason === "promotion")).toHaveLength(4);
    for (const c of out.conferences) expect(c.members.length).toBe(base.state.conferences!.find((k) => k.name === c.name)!.members.length);
  });

  it("commissioner mode rewrites the conferences before the first game, with new schedules", () => {
    const off = Season.create(seed, { seed: 4 });
    const setup = { conferences: structuredClone(off.state.conferences!) };
    expect(() => off.setConferences(setup)).toThrow(/commissioner/);
    const s = Season.create(seed, { seed: 4, settings: { commissioner: true } });
    const nd = id("Notre Dame");
    for (const c of setup.conferences) c.members = c.members.filter((t) => t !== nd);
    setup.conferences.find((c) => c.name === "ACC")!.members.push(nd);
    s.setConferences(setup);
    expect(s.teamById.get(nd)!.conference).toBe("ACC");
    const ndConf = s.state.games.filter((g) => g.kind === "regular" && g.conference_game && (g.home_id === nd || g.away_id === nd));
    expect(ndConf.length).toBeGreaterThanOrEqual(8);
    expect(s.state.realign!.history.find((m) => m.team_id === nd)?.reason).toBe("commissioner");
  });

  it("promotion and relegation run at the rollover and the next season plays the new conferences", () => {
    const s = Season.create(seed, { seed: 6, settings: { realignment: "promotion" } });
    expect(() => s.updateSettings({ realignment: "market" })).toThrow(/when a league starts/);
    runSim(s, { kind: "end_of_season" });
    const { next } = s.nextSeason(seed.coaches);
    const moved = next.state.realign!.history.filter((m) => m.reason === "promotion");
    expect(moved).toHaveLength(4);
    for (const m of moved) {
      expect(next.teamById.get(m.team_id)!.conference).toBe(m.to);
      expect(next.teamById.get(m.team_id)!.power).toBe(true);
      const conf = next.state.games.filter((g) => g.conference_game && (g.home_id === m.team_id || g.away_id === m.team_id));
      expect(conf.every((g) => next.teamById.get(g.home_id === m.team_id ? g.away_id : g.home_id)!.conference === m.to)).toBe(true);
      expect(conf.length).toBeGreaterThanOrEqual(7);
    }
    expect(next.state.news.some((n) => n.kind === "conference" && /is promoted/.test(n.headline))).toBe(true);
    // Each headline once.
    const heads = next.state.news.filter((n) => n.kind === "conference" || n.kind === "coaching").map((n) => n.headline + n.body);
    expect(new Set(heads).size).toBe(heads.length);
    // Prestige moved with the season.
    expect(Object.keys(next.state.prestige ?? {}).length).toBeGreaterThan(100);
  }, 240_000);
});

describe("rivalries, pairs, surprises and your pitch", () => {
  const rv = (over: Partial<RealignInputs> = {}) => inputs({ rivals: seed.rivalries, ...over });

  it("loads the great rivalries from 30 seasons of games", () => {
    const has = (a: string, b: string) => seed.rivalries!.find(([x, y]) => (x === id(a) && y === id(b)) || (x === id(b) && y === id(a)));
    expect(has("Michigan", "Ohio State")?.[2]).toBe(1);
    expect(has("Texas", "Texas A&M")?.[2]).toBe(1);
    expect(has("BYU", "Utah")?.[2]).toBe(1);
    expect(has("Alabama", "Ohio State")).toBeUndefined();
  });

  it("a conference can invite two rivals together", () => {
    const score = new Map(base.mediaScores());
    score.set(id("BYU"), 3.2); score.set(id("Utah"), 3.2);
    const out = realign(rv({ score, year: 2028, seed: 5 }));
    const to = out.state.pending.filter((p) => p.team_id === id("BYU") || p.team_id === id("Utah"));
    expect(to).toHaveLength(2);
    expect(to[0].to).toBe(to[1].to);
    expect(out.news.some(([h, b]) => /BYU and Utah|Utah and BYU/.test(h) && /rivals move together/.test(b))).toBe(true);
  });

  it("surprises are rare, seeded and labeled", () => {
    let n = 0;
    for (let sd = 1; sd <= 40; sd++) {
      const a = realign(rv({ seed: sd, year: 2028 })), b = realign(rv({ seed: sd, year: 2028 }));
      expect(a.news).toEqual(b.news);
      if (a.news.some(([, body]) => body.includes("A surprise"))) n++;
    }
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThan(16);
  });

  it("your pitch: each school answers for itself, rivals and exit fees weighed, and eight yeses form it", () => {
    const boise = id("Boise State");
    const ask = ["San Diego State", "Fresno State", "UNLV", "Memphis", "Tulane", "James Madison", "Utah State", "Air Force", "Washington State", "Ohio State"].map(id);
    const t = pitchTerms({ state: base.state.realign!, conferences: base.state.conferences!, teams: base.teams, score: base.mediaScores(), user: boise, members: ask, year: 2026, pcsa: true, rivals: seed.rivalries });
    const row = (s: string) => t.rows.find((r) => r.team_id === id(s))!;
    expect(row("Ohio State").yes).toBe(false);
    expect(row("Ohio State").why).toBe("would earn less");
    expect(row("UNLV").rivals_left).toContain("Nevada");
    expect(row("San Diego State").yes).toBe(true);
    expect(t.forms).toBe(true);
    // At the winter the schools that said yes move a season later, yours with them.
    const st = structuredClone(base.state.realign!);
    st.pitch = { name: "Western Football League", members: ask, year: 2026 };
    const out = realign(rv({ state: st, user: boise, pcsa: true }));
    const f = out.state.forming!.find((k) => k.name === "Western Football League")!;
    expect(f.reason).toBe("pitch");
    const going = out.state.pending.filter((p) => p.to === f.name).map((p) => p.team_id);
    expect(going).toContain(boise);
    expect(going).not.toContain(id("Ohio State"));
    expect(going.length).toBeGreaterThanOrEqual(8);
    expect(out.state.pitch).toBeUndefined();
    // Too few yeses and it falls short, nobody moves.
    st.pitch = { name: "Tiny League", members: ask.slice(0, 3).concat(id("Ohio State"), id("Georgia"), id("Texas"), id("Alabama")), year: 2026 };
    const flop = realign(rv({ state: st, user: boise, pcsa: true }));
    expect(flop.state.forming!.some((k) => k.name === "Tiny League")).toBe(false);
    expect(flop.news.some(([h]) => h === "The Tiny League falls short")).toBe(true);
  });

  it("a pitch goes through the season: checked, stored for the winter, and taken back with no schools", () => {
    const s = Season.create(seed, { seed: 3, user_team_id: id("Boise State") } as never);
    const ask = ["San Diego State", "Fresno State", "UNLV", "Memphis", "Tulane", "James Madison", "Utah State", "Air Force"].map(id);
    expect(() => s.pitchConference("SEC", ask)).toThrow(/taken/);
    expect(() => s.pitchConference("Western League", ask.slice(0, 3))).toThrow(/needs 8/);
    s.pitchConference("Western League", ask);
    expect(s.state.realign!.pitch).toMatchObject({ name: "Western League", members: ask });
    expect(s.pitchPreview(ask).rows).toHaveLength(8);
    s.pitchConference("", []);
    expect(s.state.realign!.pitch).toBeUndefined();
  });
});

describe("brand", () => {
  it("starts on the seed's prestige and moves with winning and recruiting", () => {
    const st = startBrand(seed.history, seed.teams, 2026);
    const same = prestigeFor(st, seed.teams, 2026);
    const t = seed.teams.find((x) => x.school === "Kansas")!;
    expect(same[t.id]).toBeCloseTo(t.prestige, 5);
    // Five 12-1 seasons and top classes for Kansas; everyone else as they were.
    let b = st, prev = t.prestige;
    for (let y = 2026; y <= 2030; y++) {
      const recs = Object.fromEntries(Object.entries(b.records[y - 1] ?? b.records[2025]).map(([k, v]) => [k, v as [number, number]]));
      recs[t.id] = [12, 1];
      const cls = { ...(b.classes[y] ?? b.classes[2026]) };
      cls[t.id] = Math.max(...Object.values(cls)) + 1;
      b = settle(recordSeason(b, y, recs, [], y + 1, cls), seed.teams, y + 1);
      // A brand is sticky: no winter moves it more than MAX_STEP points.
      expect(prestigeFor(b, seed.teams, y + 1)[t.id] - (y === 2026 ? t.prestige : prev)).toBeLessThanOrEqual(MAX_STEP + 0.05);
      prev = prestigeFor(b, seed.teams, y + 1)[t.id];
    }
    const up = prestigeFor(b, seed.teams, 2031)[t.id];
    expect(up).toBeGreaterThan(t.prestige + 15);
    expect(formula(b, seed.teams, 2031)[t.id]).toBeGreaterThan(90);
  });
});

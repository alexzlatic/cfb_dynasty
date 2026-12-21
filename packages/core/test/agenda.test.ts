import { describe, expect, it } from "vitest";
import { loadSeed } from "../src/seed.ts";
import { Season } from "../src/season.ts";
import { agenda, phaseOf } from "../src/agenda.ts";

const seed = loadSeed();

describe("the agenda follows the calendar", () => {
  const s = Season.create(seed, { seed: 3, user_team_id: 2509, settings: { keep_pbp: "none" } as never });
  const me = 2509;

  it("opens the dynasty on fall camp work, not the portal", () => {
    const a = agenda(s)!;
    expect(a.phase).toBe("preseason");
    const keys = a.now.map((x) => x.key);
    expect(keys).toEqual(expect.arrayContaining(["depth", "redshirts", "plan"]));
    expect(keys).not.toContain("shopping");
    expect(keys).not.toContain("portal");
    expect(a.ahead.map((x) => x.label)).toContain("Early signing period");
    // Every route points under the league.
    for (const x of [...a.now, ...a.watch]) expect(x.to).not.toMatch(/^#|^\//);
  });

  it("names the phase from the date", () => {
    const at = (date: string) => { const was = s.state.date; s.state.date = date; const p = phaseOf(s, me); s.state.date = was; return p; };
    const y = s.state.year;
    expect(at(`${y}-10-01`)).toBe("season");
    expect(at(`${y}-11-20`)).toBe("stretch");
    expect(at(`${y}-12-20`)).toBe("december");
    expect(at(`${y + 1}-01-05`)).toBe("portal");
    expect(at(`${y + 1}-01-25`)).toBe("signing");
  });

  it("keeps a shopping player on the watch list until the stretch run, then makes him a task", () => {
    const real = s.retentionView.bind(s);
    const view = real()!;
    const row = { ...view.rows[0], importance: 1, watch: { ...view.rows[0].watch, watch: "shopping" as const, leaving: false } };
    s.retentionView = () => ({ ...view, rows: [row] });
    const at = (date: string) => { const was = s.state.date; s.state.date = date; const a = agenda(s)!; s.state.date = was; return a; };
    try {
      const fall = at(`${s.state.year}-10-01`);
      expect(fall.now.map((x) => x.key)).not.toContain("shopping");
      expect(fall.watch.find((x) => x.key === "shopping")?.why).toMatch(/can't leave until the portal opens/);
      const late = at(`${s.state.year}-11-20`);
      expect(late.now.map((x) => x.key)).toContain("shopping");
      expect(late.watch.map((x) => x.key)).not.toContain("shopping");
    } finally {
      s.retentionView = real;
    }
  });
});

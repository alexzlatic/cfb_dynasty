import { describe, expect, it } from "vitest";
import { hardCapSeason, pcsaMode, pcsaOn, pcsaSeason, transferCostsSeason } from "../src/law.ts";
import { buyout, type CoachRec } from "../src/carousel.ts";

describe("Protect College Sports Act", () => {
  it("phases in on its real dates, and reads older leagues' true/false", () => {
    expect(pcsaMode(true)).toBe("start");
    expect(pcsaMode(false)).toBe("off");
    expect(pcsaOn("enacted", "2026-12-31")).toBe(false);
    expect(pcsaOn("enacted", "2027-01-02")).toBe(true);
    expect(pcsaOn("off", "2030-01-01")).toBe(false);
    expect(pcsaOn("start", "2026-08-01")).toBe(true);
    // Roster money: the retention fund from the 2027 season, collective money under the cap from 2028.
    expect([2026, 2027].map((y) => pcsaSeason("enacted", y))).toEqual([false, true]);
    expect([2027, 2028].map((y) => hardCapSeason("enacted", y))).toEqual([false, true]);
    expect(hardCapSeason("enacted", 2029, false)).toBe(false);
    expect(hardCapSeason("start", 2026)).toBe(true);
  });

  it("charges a season only for a second transfer with no exception", () => {
    const base = { on: true, moves: 1, years: 1, coachLeft: false };
    expect(transferCostsSeason(base)).toBe(true);
    expect(transferCostsSeason({ ...base, moves: 0 })).toBe(false);
    expect(transferCostsSeason({ ...base, coachLeft: true })).toBe(false);
    expect(transferCostsSeason({ ...base, years: 3 })).toBe(false);
    expect(transferCostsSeason({ ...base, on: false })).toBe(false);
  });

  it("caps buyouts in contracts signed under the Act at a year's base salary", () => {
    const c = { salary: 8_000_000, through: 2031 } as CoachRec;
    expect(buyout(c, 2027)).toBe(22_400_000);
    expect(buyout({ ...c, capped: true }, 2027)).toBe(1_200_000);
  });
});

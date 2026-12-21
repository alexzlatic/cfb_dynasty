import type { ISODate } from "./dates.ts";

/**
 * The Protect College Sports Act (S. 4668), as Congress passed it: the House amended it 218-205 on
 * December 15, 2026 and the Senate agreed 71-27 on December 20. Which of its rules are in force, and when.
 *
 *   enacted: the Act on its real timeline (the default). It takes effect when it's signed (taken as
 *            January 1, 2027): one free transfer, five seasons in five years, the tighter fair-market-value
 *            test, the mid-season coaching rule, capped buyouts and the 22-school conference cap. The
 *            House's amendment moved its cap rules to January 1, 2028: the retention fund and collective
 *            money counting toward the cap start with the 2028 season (House Rules Committee text, as
 *            reported; ESPN read the retention fund as immediate).
 *   start:   every rule in force from the league's first day.
 *   off:     the world before the Act (House settlement rules only).
 *
 * Older leagues stored the setting as true (now "start") or false ("off").
 */
export type PcsaMode = "enacted" | "start" | "off";

/** The day the Act takes effect in the game (it awaits the president's signature; he has said he'll sign it). */
export const PCSA_SIGNED: ISODate = "2027-01-01";
/** The first season whose roster money falls under the Act (its cap and retention fund start January 1, 2028). */
export const PCSA_FIRST_SEASON = 2028;
/** The first season under its anti-circumvention rules (they start January 1, 2028). */
export const PCSA_HARD_CAP_SEASON = 2028;

export function pcsaMode(v: PcsaMode | boolean | undefined | null): PcsaMode {
  if (v === true) return "start";
  if (v === false || v == null) return "off";
  return v;
}

/** The Act's rules are in force on this day (transfers, eligibility, coaching, conferences, fair-market value). */
export function pcsaOn(v: PcsaMode | boolean | undefined, date: ISODate): boolean {
  const m = pcsaMode(v);
  return m === "start" || (m === "enacted" && date >= PCSA_SIGNED);
}

/** The Act governs the roster money of the season that starts in `year` (the retention fund, the tighter review). */
export function pcsaSeason(v: PcsaMode | boolean | undefined, year: number): boolean {
  const m = pcsaMode(v);
  return m === "start" || (m === "enacted" && year >= PCSA_FIRST_SEASON);
}

/**
 * Collective money counts toward the cap in the season that starts in `year`: the Act's associated-entity rule
 * (deals with boosters and collectives count against the cap and the retention fund). `collectiveCap` false
 * keeps the collective on top of the cap, as before the Act.
 */
export function hardCapSeason(v: PcsaMode | boolean | undefined, year: number, collectiveCap = true): boolean {
  if (!collectiveCap) return false;
  const m = pcsaMode(v);
  return m === "start" || (m === "enacted" && year >= PCSA_HARD_CAP_SEASON);
}

/**
 * A second transfer costs a season unless an exception applies: his head coach left, or he's a graduate
 * transfer (he has played four seasons). Transfers made before the Act took effect don't count.
 */
export function transferCostsSeason(x: { on: boolean; moves: number; years: number; coachLeft: boolean }): boolean {
  return x.on && x.moves >= 1 && !x.coachLeft && x.years < 3;
}

/** The Act's cap on buyouts in new contracts (at schools with more than $80M in athletics revenue): his average annual base salary. */
export const BASE_SALARY_SHARE = 0.15;

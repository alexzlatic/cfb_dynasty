# Conferences

A league starts with the real 2026 conferences or with your own (New league > Conferences > Custom).
`core/src/conferences.ts` holds the model; the league keeps it in `state.conferences` and
`state.tie_ins`, and `Season` places every team from it (`placeTeams`), so a team's `conference`,
`division` and `power` always match the league's conferences.

## What a conference sets

| field | meaning |
|---|---|
| `tier` | `power` plays like the P4 (money, recruiting reach, neutral-site title game), `group` like the Group of Five, `independent` has no conference play |
| `members` | FBS team ids; every FBS school is in exactly one conference (independents included) |
| `divisions` | two divisions whose winners meet in the title game, or null for the top two |
| `title_game` | plays a title game (with the league's title-game setting on); otherwise the standings leader is champion |
| `conf_games` | conference games per member |
| `cfp_bids` | playoff spots kept for the conference's best teams in the committee's ranking, before the champions' automatic bids and the at-large picks |

Tie-ins map each bowl to two sides, each a list of conference names (empty = at-large). Bowls the
setup leaves out keep their real tie-ins, minus conferences the league doesn't have. Finance code can
read a bowl's conferences from `Season.bowlSlate()` and a school's conference and tier from its team.

## Schedules

A conference whose members or number of conference games differ from the real one gets a new
conference schedule (`conferenceSchedule`); the rest keep their real 2026 games. Its real conference
games in the busy weeks are dropped (late games such as Army-Navy stay), schools without room drop
non-conference games (mid-season first, their last game last), and a randomized greedy fills each
week, tightest schools first, division mates first, no repeat opponents, home and away kept even.
Schools that lost games then play each other in shared open weeks, up to their old count (at most 12).

## Rules

Not every setup can start a league: every conference needs 4+ schools, conference games at most
members - 1, guaranteed playoff spots no more than the field, and unless the Protect College Sports Act
is off, at most 22 schools (`PCSA_CAP`; the Senate's bill said 20, the final law 22). Realignment keeps to
22 from the first winter the Act is in force.

## Realignment between seasons

Chosen when a league starts (`settings.realignment`, fixed after that); `core/src/realign.ts`, run in
`Season.nextSeason` before the schedule is built, so any conference that changed gets a new
conference schedule.

- **market** (default). Each school has a media score: 1.6 x brand + 0.8 x log10(crowd / 20k) +
  three-season winning percentage + 0.25 per playoff trip in the last three seasons (up to three).
  The opening scores use the real 2023-25 records and playoff fields (`data/seed/<week>/history/`), so the
  real deals are scored on real seasons. Each conference has a TV deal (`state.realign.deals`) that pays
  every member the same: the real 2025-26 payouts at the start, ending on the real deals' approximate
  dates, growing 3% a year. When a deal runs out it renews for 6-8 seasons at
  `old payout x 1.03 x exp(b x (average score now - average score at signing))`, with `b` fit across the
  real conferences at the start (about 2.2). A conference paying $15M+ a school (grown 3% a year) plays as
  a power conference, and one under $10M drops to Group of Six.
  - **Invitations.** A conference whose deal ends within two seasons, or that just lost schools, invites up
    to two schools that would lift its average score (by 0.05, plus 0.05 per member past 16, plus 0.15 per
    1,000 miles from its centroid), up to 20 schools with the Act and 24 without; a conference short of
    eight invites as many as it needs with a lower bar. A school accepts when the raise beats its exit fee
    (two years' payout leaving mid-deal, half a year at the end) and is at least 15% (Group of Six), 30%
    (power) or 50% (independents). Moves are announced after a season and take effect a season later; a
    school that moved stays put for four seasons. The exit fee is charged in the school's last season in
    its old conference, and that conference's other schools split it.
  - **Rivalries** (`data/seed/<week>/rivalries.json`, built by `importer/build_seed.py` from 30 seasons of
    games: 89 pairs that kept meeting as a season's last game, at a neutral site or out of conference, weight 1
    for the great ones and 0.5 for the rest). A school counts 6% of a new deal per rivalry weight it would keep
    or gain there and loses as much per rival it leaves behind (the effect is capped at -25%/+30%). A conference
    sees a school's rivals among its members as 0.08 of media score each.
  - **Pairs.** A conference can invite two schools together, rivals or neighbors from the same conference
    within 450 miles (Utah and BYU, Clemson and Miami), each answering for itself with its partner counted.
    A pair is worth 0.05 of media score more than its average, so packages are often chosen first.
  - **Surprises.** About one winter in five (seeded, so a replay matches) brings one: a renewing deal 12-25%
    over or 10-15% under its value, a school that takes an invitation the numbers say it would turn down (within
    15%), or a conference reaching for a school just under its bar. The news says when something was a surprise.
  - **Your pitch.** League > Conferences > Propose a new conference: name it and pick schools (8 to the cap,
    yours included). The panel prices the deal (the fit at the schools' average score, times what conferences of
    that tier get against the fit, never more than 10% over the richest deal there is) and shows each school's
    answer as things stand. Every school answers for itself at the winter like an invitation: the raise its tier
    wants, rivalries weighed, its exit fee paid back within six seasons, no school that is already moving or moved
    in the last four seasons. With 8 yeses the conference forms and plays a season later (your exit fee is
    charged like anyone's); otherwise the news lists who turned it down and why. One pitch a season
    (`pitch_conference`), changed or taken back until the season ends.
  - **Your school is asked.** An invitation or a case for going independent becomes an offer on League >
    Conferences; nothing moves until you answer (`answer_invite`), and an unanswered offer lapses at the
    next rollover.
  - **Folding takes dire straits.** A conference under eight schools keeps playing and recruiting; it folds
    only if it is under six two seasons after it fell short, or under four at any time. Its schools join the
    nearest conference of the same tier or lower with room, so a Group of Six fold never lands a school in a
    power conference.
  - **Going independent** is possible but rare (an independent's deal then renews like a conference's, moving with its score): once a school's conference deal is within a season of its
    end, it leaves if its own deal (anchored on Notre Dame's NBC deal at its score, rising slowly above it and
    steeply down to about $1.5M at a score of 1) plus its playoff share, less its exit fee over six years and
    what the conference itself is worth ($15M power, $8M Group of Six: the schedule, the playoff path, a home
    for other sports), beats staying by 50%. At the start nobody qualifies; it takes a dynasty near the
    ceiling of the score (about 4) in a conference that has slipped. A school that goes independent takes a
    6-point prestige hit that fades by a quarter each season.
  - **New conferences**, at most one every six seasons, each move announced like any other:
    - *a split*: a conference of 20+ schools near its deal's end whose best half would sign a deal 40%
      richer alone (at most 60%: the fit doesn't reach above the real conferences; 25% chance a season);
      the best half leaves under a new name.
    - *a breakaway*: the best Group of Six schools within 900 miles of one of the top six, 8-10 of them,
      each paid 2.5 times what it gets now (and enough to cover its exit fee in six years), build a stronger
      conference (10% chance a season). It plays as power if its deal reaches the power line.
    A new conference keeps the bowl tie-ins of the conference most of its schools came from.
- **promotion**. After every season, the last-place school over two seasons in each power conference
  swaps with the best Group of Six school (power conferences pick in name order).
- **fixed**. Conferences never change on their own.

**Commissioner mode** (`settings.commissioner`, off by default, can be turned on in Settings) lets you
rewrite the conferences on League > Conferences before a season's first game (`set_conferences` action).

Schools get their conference's payout as TV money in the budget (`Team.media`) plus their conference's
share of the playoff contract (`cfpShare`: about $21.5M a school in the Big Ten and SEC, $13.5M ACC, $12M
Big 12, $1.8M Group of Six, scaled by payout for new conferences); independents keep their own deals
(`state.realign.solo`) and an independent with a deal at the power line plays as power. Outside the power
conferences half of any TV raise since the league began reaches football's revenue-share budget.

## Brand: prestige and crowds move with results

Prestige follows the importer's formula, 45% five-year win percentage (percentile) + 55% recruiting class
rank over five years (percentile), kept season by season in `state.brand` (`core/src/brand.ts`). A school's
prestige is its seed prestige plus how far its brand has moved since the league began (so the start
matches the real ratings), plus fading hits such as going independent, kept between 1 and 99.9. A brand is
sticky: each winter it moves 30% of the way toward what the formula says, at most 4 points, so a single
odd season barely shows and it takes a run of them to remake a program. It is
recomputed at every rollover (`state.prestige`), and crowds follow it: a school's expected attendance moves
1% per point of prestige above or below where it started (never below 60%). Prestige then feeds the media
score, recruiting and money, so a run of winning and good classes moves a program up, and losing moves it
down.


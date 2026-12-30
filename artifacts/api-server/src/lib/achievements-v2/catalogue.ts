/**
 * Achievements v2 catalogue: the signed-off design (docs: "TKDL Achievements: sanity check and new catalogue").
 *
 * Three kinds:
 * - TRACK: one counter with several levels; its metal comes from how far along the levels you are.
 * - FEAT: a one-off moment; `secret` ones show only a hint until earned; `liveOnly` ones need a detail that was
 *   never saved, so they can only be earned from launch (never credited from history).
 * - SEASON goal: a small target counted within one league season; every season's completion is kept.
 *
 * Each item names a `metric`, worked out by the area's evaluator (league.ts and friends). Text uses {n} for the target.
 */
export type Area = "LEAGUE" | "TEAMS" | "PRACTICE" | "MASTER501" | "MODES" | "CAREER";
export type Metal = "BRONZE" | "SILVER" | "GOLD" | "PLATINUM" | "DIAMOND";

export type TrackDef = { kind: "TRACK"; key: string; area: Area; title: string; goal: string; metric: string; levels: number[]; unit?: "%" | "rank"; scorer?: boolean; dice?: boolean };
export type FeatDef = { kind: "FEAT"; key: string; area: Area; title: string; goal: string; metric: string; points: number; secret?: { hint: string }; liveOnly?: boolean; scorer?: boolean; showpiece?: boolean; dice?: boolean };
export type SeasonDef = { kind: "SEASON"; key: string; area: Area; title: string; goal: string; metric: string; targets: number[] };
export type AchievementDef = TrackDef | FeatDef | SeasonDef;

const track = (area: Area, key: string, title: string, goal: string, metric: string, levels: number[], extra: Partial<TrackDef> = {}): TrackDef =>
  ({ kind: "TRACK", area, key, title, goal, metric, levels, ...extra });
const feat = (area: Area, key: string, title: string, goal: string, metric: string, points: number, extra: Partial<FeatDef> = {}): FeatDef =>
  ({ kind: "FEAT", area, key, title, goal, metric, points, ...extra });
const season = (area: Area, key: string, title: string, goal: string, metric: string, targets: number[]): SeasonDef =>
  ({ kind: "SEASON", area, key, title, goal, metric, targets });

/**
 * Practice game families: one "games played" track each. `match` tests a practice session's game key; keys have
 * varied over time ("501" and "501_double_out", "atc" and "around_the_world"), so the patterns are deliberately loose.
 * Team and multi-player keys never reach practice. Exported for the evaluator (areas.ts).
 */
export const GAME_FAMILIES: { key: string; title: string; goal: string; match: RegExp }[] = [
  { key: "game-x01", title: "X01 regular", goal: "Play {n} X01 practice games (301, 501 and the rest)", match: /^\d{3,4}(_|$)|x01|^bull_finish$/ },
  { key: "game-cricket", title: "Cricket regular", goal: "Play {n} Cricket practice games", match: /cricket|tactics/ },
  { key: "game-clock", title: "Round the clock", goal: "Play {n} Around the World and Round the Clock games", match: /around|clock|^atc$|round_the_board|bermuda/ },
  { key: "game-shanghai", title: "Shanghai regular", goal: "Play {n} games of Shanghai", match: /shanghai/ },
  { key: "game-halve-it", title: "Halve-It regular", goal: "Play {n} games of Halve-It", match: /halve/ },
  { key: "game-killer", title: "Killer regular", goal: "Play {n} games of Killer", match: /killer/ },
  { key: "game-bobs-27", title: "Bob's 27 regular", goal: "Play {n} games of Bob's 27", match: /bob/ },
  { key: "game-baseball", title: "Baseball regular", goal: "Play {n} games of Baseball Darts", match: /baseball/ },
  { key: "game-golf", title: "Golf regular", goal: "Play {n} rounds of Golf Darts", match: /golf/ },
  { key: "game-football", title: "Football regular", goal: "Play {n} games of Football Darts", match: /football/ },
  { key: "game-checkout", title: "Checkout drills", goal: "Play {n} checkout drills (Checkout Challenge, Shooting Gallery, Pick a Double)", match: /checkout|shooting|pick_a_double|double_or_nothing/ },
  { key: "game-scoring", title: "Scoring drills", goal: "Play {n} scoring drills (High Score, Count Up, Accumulator, 180 Challenge)", match: /high_score|count_up|accumulator|one_eighty/ },
  { key: "game-99-darts", title: "99 Darts regular", goal: "Play {n} rounds of 99 Darts", match: /99_darts|ninety/ },
  { key: "game-bull", title: "Bull games", goal: "Play {n} bull games (Bull Rush, Dead Centre, Nearest the Bull)", match: /bull_rush|dead_centre|nearest_bull/ },
  { key: "game-tennis", title: "Tennis regular", goal: "Play {n} games of Darts Tennis", match: /tennis/ },
  { key: "game-battleship", title: "Battleship regular", goal: "Play {n} games of Battleship Darts", match: /battleship/ },
  { key: "game-snooker", title: "Snooker regular", goal: "Play {n} games of Snooker Darts", match: /snooker/ },
  { key: "game-noughts", title: "Noughts & Crosses regular", goal: "Play {n} games of Noughts & Crosses", match: /noughts/ },
  { key: "game-races", title: "Race games", goal: "Play {n} race games (Grand National, Hare and Hounds, Donkey Derby, Snakes & Ladders, Chase the Dragon)", match: /grand_national|hare|donkey|snakes|dragon/ },
  { key: "game-party", title: "Party games", goal: "Play {n} party games (Quackshot, Limbo, Fight Game and friends)", match: /quackshot|limbo|fight_game|follow_the_leader|blind_killers|knockout|oche_roulette|prisoner|high_low|three_in_a_bed|^legs$|sudden_death|scram|fives|gotcha|no_black/ },
  { key: "game-pro-drills", title: "Pro drills", goal: "Play {n} pro drills (JDC Challenge, Exponential Bundle, Straight Line)", match: /jdc|exponential|straight_line/ },
];
/** Party games for Party animal (distinct keys tried). */
export const PARTY_GAME = GAME_FAMILIES.find(f => f.key === "game-party")!.match;

export const LEAGUE_CATALOGUE: AchievementDef[] = [
  // Tracks: results (every recorded league match counts)
  track("LEAGUE", "league-wins", "League wins", "Win {n} league matches", "wins", [1, 5, 10, 25, 50, 100, 150, 250]),
  track("LEAGUE", "league-matches", "Matches played", "Play {n} league matches", "matches", [5, 10, 25, 50, 100, 200, 350, 500]),
  track("LEAGUE", "players-beaten", "Different players beaten", "Beat {n} different players", "distinctBeaten", [1, 3, 5, 8, 12, 16, 20]),
  track("LEAGUE", "winning-run", "Best winning run", "Win {n} league matches in a row", "bestRun", [3, 5, 7, 10, 15]),
  track("LEAGUE", "stake-points", "Points won from stakes", "Win {n} points from stakes", "stakePointsWon", [25, 50, 100, 200, 350, 500, 1000]),
  track("LEAGUE", "peak-elo", "Peak ELO", "Reach {n} ELO", "peakElo", [1050, 1100, 1150, 1200, 1300, 1400, 1500]),
  track("LEAGUE", "seasons-played", "Seasons played", "Play in {n} league seasons", "seasonsPlayed", [1, 2, 3, 6, 9, 12]),
  track("LEAGUE", "big-stake-wins", "Wins on a stake of 10+", "Win {n} matches on a stake of 10 or more", "stake10Wins", [1, 5, 10, 25, 50]),
  track("LEAGUE", "eliminations", "Players eliminated", "Eliminate {n} players", "eliminations", [1, 3, 5, 10, 20]),
  track("LEAGUE", "formats-won", "Formats won in", "Win in {n} different formats", "formatsWon", [2, 3, 5, 8, 12]),
  track("LEAGUE", "rival-wins", "Wins against your most-beaten opponent", "Beat the same player {n} times", "mostBeatenWins", [3, 5, 10, 15, 20]),
  track("LEAGUE", "top-three", "Top-3 season finishes", "Finish a season in the top 3 {n} times", "top3Finishes", [1, 2, 3, 5]),
  track("LEAGUE", "titles", "League titles", "Win {n} league titles", "titles", [1, 2, 3, 5]),
  // Tracks: scoring (league matches played on the app's scorer)
  track("LEAGUE", "league-180s", "League 180s", "Hit {n} 180s in league matches", "s180", [1, 5, 10, 25, 50, 100], { scorer: true }),
  track("LEAGUE", "league-140s", "League 140+ visits", "Hit {n} visits of 140+ in league matches", "s140plus", [5, 25, 50, 100, 250], { scorer: true }),
  track("LEAGUE", "league-tons", "League tons", "Hit {n} visits of 100+ in league matches", "s100plus", [10, 50, 100, 250, 500], { scorer: true }),
  track("LEAGUE", "league-checkouts", "League checkouts", "Hit {n} checkouts in league matches", "checkouts", [5, 25, 50, 100, 250], { scorer: true }),
  track("LEAGUE", "league-checkout-rate", "League checkout rate", "Hit {n}% of your last 100 darts at a double", "checkoutRate", [15, 20, 25, 30, 35], { unit: "%", scorer: true }),
  track("LEAGUE", "scorer-matches", "Matches played on the scorer", "Play {n} league matches on the scorer", "scorerMatches", [5, 25, 50, 100, 250], { scorer: true }),
  // Feats
  feat("LEAGUE", "giant-killer", "Giant killer", "Beat the player who finishes that season top of the table", "giantKiller", 50),
  feat("LEAGUE", "champions-scalp", "Champion's scalp", "Beat the reigning league champion", "championsScalp", 40),
  feat("LEAGUE", "upset-of-the-night", "Upset of the night", "Win a match that earns you 25+ ELO", "upsetElo", 40),
  feat("LEAGUE", "all-in", "All in", "Win a match on a stake of 20+ points", "allIn", 30),
  feat("LEAGUE", "double-or-quits", "Double or quits", "Win two 10+ stake matches back to back", "doubleOrQuits", 40),
  feat("LEAGUE", "revenge", "Revenge", "Beat a player in your next meeting after they beat you", "revenge", 20),
  feat("LEAGUE", "bounce-back", "Bounce back", "Win 3 in a row straight after losing 3 in a row", "bounceBack", 40),
  feat("LEAGUE", "big-night", "Big night", "Win 3 league matches on the same day", "bigNight", 30),
  feat("LEAGUE", "perfect-week", "Perfect week", "Win 5 matches in a week without a loss", "perfectWeek", 50),
  feat("LEAGUE", "clean-sweep", "The Grand Slam", "Beat everyone who played in a season (players with no games that season don't count)", "cleanSweep", 150, { showpiece: true }),
  feat("LEAGUE", "full-house", "Full house", "Play everyone who played in a season (players with no games that season don't count)", "fullHouse", 40),
  feat("LEAGUE", "unbeaten-season", "Unbeaten season", "Finish a season with 10+ matches and no losses", "unbeatenSeason", 100),
  track("LEAGUE", "untouchable", "Untouchable", "Finish {n} seasons in a row without being eliminated", "survivedStreak", [1, 2, 3, 5, 8]),
  track("LEAGUE", "ever-present", "Ever-present", "Play in {n} seasons in a row", "presentStreak", [2, 3, 5, 8, 12]),
  feat("LEAGUE", "debut-win", "Dream debut", "Win your very first league match", "debutWin", 20),
  feat("LEAGUE", "milestone-match", "Milestone match", "Win your 100th league match", "milestoneMatch", 40),
  feat("LEAGUE", "founding-member", "Founding member", "Play in the league's first ever season", "foundingMember", 50),
  feat("LEAGUE", "seven-days", "Seven-day wonder", "Win a league match on every day of the week", "sevenDays", 40),
  feat("LEAGUE", "night-owl", "Night owl", "Win a league match after 10pm", "nightOwl", 20),
  feat("LEAGUE", "early-doors", "Early doors", "Win a league match before midday", "earlyDoors", 20),
  feat("LEAGUE", "marathon-night", "Marathon night", "Play 5 league matches in one day", "marathonNight", 30),
  feat("LEAGUE", "double-take", "Double take", "Beat the same player twice in one day", "doubleTake", 20),
  feat("LEAGUE", "giant-leap", "Giant leap", "Gain 100 ELO in a single week", "giantLeap", 50),
  feat("LEAGUE", "festive-fixture", "Festive fixture", "Win a league match between Christmas Eve and Boxing Day", "festive", 30),
  feat("LEAGUE", "friday-13th", "Unlucky for some", "Win a league match on Friday the 13th", "friday13", 40, { secret: { hint: "Some dates are unluckier than others." } }),
  feat("LEAGUE", "survivor", "Survivor", "Play 20+ matches in a season and finish it on points", "survivor", 40),
  feat("LEAGUE", "rivalry", "Rivalry", "Play the same opponent 10 times", "rivalry10", 20),
  feat("LEAGUE", "nemesis", "Nemesis", "Beat the player who has beaten you most, once they've beaten you 3 times", "nemesis", 50),
  feat("LEAGUE", "kingmaker", "Kingmaker", "Beat the season's eventual champion in its final week", "kingmaker", 50),
  feat("LEAGUE", "grudge-match", "Grudge match", "Win a 10+ stake match against the opponent you've played most", "grudgeMatch", 40),
  feat("LEAGUE", "iron-man", "Iron man", "Play at least one match in every week of a season", "ironMan", 60),
  feat("LEAGUE", "back-from-the-brink", "Back from the brink", "Win a league match when you're on 1 point", "backFromBrink", 80, { secret: { hint: "Something happens at 1 point." }, liveOnly: true }),
  feat("LEAGUE", "maximum-pressure", "Maximum pressure", "Hit two 180s in one league match", "two180s", 30, { scorer: true }),
  feat("LEAGUE", "hat-trick", "Hat-trick", "Hit three 180s in one league match", "three180s", 60, { scorer: true }),
  feat("LEAGUE", "ice-cold", "Ice cold", "Win a league match hitting half your darts at a double (6+ darts)", "iceCold", 40, { scorer: true }),
  feat("LEAGUE", "answer-back", "Answer back", "Hit a 180 in a match where your opponent hit two", "answerBack", 30, { scorer: true }),
  // Tracks added Nov 2026
  track("LEAGUE", "league-x01-wins", "X01 wins", "Win {n} league matches of 301, 501 or another X01 game", "x01Wins", [5, 10, 25, 50, 100, 150]),
  track("LEAGUE", "league-cricket-wins", "Cricket wins", "Win {n} league Cricket matches", "cricketWins", [3, 5, 10, 25, 50]),
  track("LEAGUE", "league-darts", "League darts thrown", "Throw {n} darts in league matches", "leagueDarts", [500, 2500, 5000, 10000, 25000], { scorer: true }),
  track("LEAGUE", "league-170s", "League 170+ visits", "Hit {n} visits of 170 or more in league matches", "s170plus", [1, 2, 3, 5, 10], { scorer: true }),
  // Feats added Nov 2026: Scottish and seasonal dates, and a few more moments
  feat("LEAGUE", "burns-night", "Burns Night", "Win a league match on 25 January", "burnsNight", 30),
  feat("LEAGUE", "st-andrews-day", "St Andrew's Day", "Win a league match on 30 November", "stAndrews", 30),
  feat("LEAGUE", "hogmanay", "Hogmanay", "Win a league match on 31 December", "hogmanay", 30),
  feat("LEAGUE", "bonfire-night", "Bonfire Night", "Win a league match on 5 November", "bonfireNight", 20),
  feat("LEAGUE", "trick-or-treat", "Trick or treat", "Win a league match on Halloween", "halloween", 20),
  feat("LEAGUE", "sweetheart", "Sweetheart", "Win a league match on Valentine's Day", "valentines", 20),
  feat("LEAGUE", "leap-day", "Once in four years", "Win a league match on 29 February", "leapDay", 60, { secret: { hint: "This one only comes round every four years." } }),
  feat("LEAGUE", "lunch-break", "Lunch break", "Win a league match between noon and 2pm", "lunchBreak", 20),
  feat("LEAGUE", "weekend-warrior", "Weekend warrior", "Win a league match on both days of a weekend", "weekendWarrior", 20),
  feat("LEAGUE", "three-peat", "Three-peat", "Beat the same player three meetings in a row", "threePeat", 30),
  // Season goals
  season("LEAGUE", "season-wins", "Win matches", "Win {n} league matches this season", "seasonWins", [5, 10, 15]),
  season("LEAGUE", "season-beaten", "Beat different players", "Beat {n} different players this season", "seasonDistinctBeaten", [5]),
  season("LEAGUE", "season-run", "Winning run", "Win {n} in a row this season", "seasonBestRun", [3]),
  season("LEAGUE", "season-formats", "Mix it up", "Win in {n} different formats this season", "seasonFormatsWon", [3]),
  season("LEAGUE", "season-matches", "Regular", "Play {n} league matches this season", "seasonMatches", [15]),
  season("LEAGUE", "season-top-five", "Finish strong", "Finish the season in the top 5", "seasonTopFive", [1]),
];

export const TEAMS_CATALOGUE: AchievementDef[] = [
  // Doubles
  track("TEAMS", "doubles-wins", "Team wins", "Win {n} doubles matches", "teamWins", [1, 5, 10, 20, 35, 50]),
  track("TEAMS", "doubles-matches", "Team matches played", "Play {n} doubles matches", "teamMatches", [5, 10, 25, 50, 100]),
  track("TEAMS", "doubles-partners", "Partners you've won with", "Win with {n} different partners", "partnersWonWith", [1, 2, 3, 5]),
  track("TEAMS", "doubles-teams-beaten", "Different teams beaten", "Beat {n} different teams", "teamsBeaten", [1, 3, 5, 8, 12]),
  track("TEAMS", "doubles-seasons", "Seasons in a team", "Play {n} doubles seasons", "teamSeasons", [1, 2, 3, 5]),
  feat("TEAMS", "lone-wolf", "Lone wolf", "Win a combined match as the solo side", "loneWolf", 50),
  feat("TEAMS", "safe-pair-of-hands", "Safe pair of hands", "Win a team match on a stake of 20+", "safePair", 30),
  feat("TEAMS", "in-sync", "In sync", "Win 5 team matches in a row", "inSync", 40),
  feat("TEAMS", "top-pair", "Top pair", "Finish a season top of the doubles table", "topPair", 80),
  feat("TEAMS", "podium-pair", "Podium pair", "Finish a doubles season in the top 3", "neverSplit", 40),
  feat("TEAMS", "inseparable", "Inseparable", "Win the doubles season without losing a match", "inseparable", 150, { showpiece: true }),
  feat("TEAMS", "doubles-debut", "Partners in crime", "Win your first ever doubles match", "doublesDebut", 20),
  feat("TEAMS", "threes-company", "Three's company", "Play a doubles season in a team of three", "threesCompany", 20),
  feat("TEAMS", "reunited", "Reunited", "Get drawn with the same partner in two different seasons", "reunited", 30),
  track("TEAMS", "doubles-stake-points", "Team points from stakes", "Win {n} points from stakes in doubles", "teamStakePoints", [10, 25, 50, 100, 200]),
  feat("TEAMS", "double-header", "Double header", "Win two doubles matches on the same day", "doubleHeader", 20),
  season("TEAMS", "season-team-wins", "Team season goal", "Win {n} doubles matches this season", "seasonTeamWins", [5, 10]),
  // Shift Wars (a department's recorded results count for its members)
  track("TEAMS", "shift-wins", "Department wins", "Your department wins {n} Shift Wars matches", "deptWins", [1, 5, 10, 25, 50]),
  track("TEAMS", "shift-matches", "Shift Wars matches played", "Your department plays {n} Shift Wars matches", "deptMatches", [5, 10, 25, 50, 100]),
  track("TEAMS", "shift-depts-beaten", "Departments beaten", "Beat {n} different departments", "deptsBeaten", [1, 2]),
  track("TEAMS", "shift-seasons", "Seasons on the rota", "Be on the rota for {n} Shift Wars seasons", "seasonsOnRota", [1, 2, 3, 5]),
  feat("TEAMS", "clocking-in", "Clocking in", "Your department plays the first Shift Wars match of a season", "clockingIn", 20),
  feat("TEAMS", "overtime", "Overtime", "Win a multi-department match", "overtime", 30),
  feat("TEAMS", "big-shift", "Big shift", "Win on a stake of 20+", "bigShift", 30),
  feat("TEAMS", "night-shift", "Night shift", "Play 3 Shift Wars matches on one day", "nightShift", 30),
  feat("TEAMS", "employee-of-the-month", "Employee of the month", "Your department wins the Shift Wars season", "employeeOfMonth", 80),
  feat("TEAMS", "friday-feeling", "Friday feeling", "Your department wins a Shift Wars match on a Friday", "fridayFeeling", 20),
  feat("TEAMS", "full-rota", "Full rota", "Your department plays in every week of a Shift Wars season", "fullRota", 40),
  feat("TEAMS", "weekend-shift", "Weekend shift", "Your department wins a Shift Wars match on a weekend", "weekendShift", 20),
  // Showdown (monthly picked teams)
  track("TEAMS", "showdown-wins", "Showdown wins", "Win {n} Showdown games", "showdownWins", [1, 5, 10, 20, 35]),
  track("TEAMS", "showdowns-won", "Showdowns won", "Be on the winning team in {n} Showdowns", "showdownTitles", [1, 2, 3, 5, 8]),
  feat("TEAMS", "skipper", "Skipper", "Captain your team to a Showdown win", "skipper", 60),
  feat("TEAMS", "number-one-pick", "Number One Pick", "Be the first player picked and win the Showdown", "numberOnePick", 40),
  feat("TEAMS", "last-pick-hero", "Last Pick Hero", "Be the last player picked, then finish with the most wins on your team", "lastPickHero", 50),
  feat("TEAMS", "clean-sheet", "Clean Sheet", "Beat every player on the other team in a Showdown month, without losing one", "cleanSheet", 100, { showpiece: true }),
  season("TEAMS", "season-dept-matches", "Department season goal", "Play {n} matches for your department this season", "monthMatches", [5]),
  season("TEAMS", "season-rota-regular", "Rota regular", "Play in {n} different weeks this season", "monthWeeks", [3]),
];

export const PRACTICE_CATALOGUE: AchievementDef[] = [
  track("PRACTICE", "practice-sessions", "Practice sessions", "Play {n} practice sessions", "practiceSessions", [5, 10, 25, 50, 100, 200, 400]),
  track("PRACTICE", "practice-darts", "Darts thrown in practice", "Throw {n} darts in practice", "practiceDarts", [500, 2000, 5000, 10000, 25000, 50000, 100000]),
  track("PRACTICE", "practice-180s", "Practice 180s", "Hit {n} 180s in practice", "practice180s", [1, 5, 10, 25, 50, 100, 250]),
  track("PRACTICE", "practice-checkouts", "Practice checkouts", "Hit {n} checkouts in practice", "practiceCheckouts", [5, 25, 50, 100, 250, 500]),
  track("PRACTICE", "practice-checkout-rate", "Checkout rate", "Hit {n}% of your last 100 darts at a double in practice", "practiceCheckoutRate", [10, 15, 20, 25, 30, 35, 40], { unit: "%" }),
  track("PRACTICE", "practice-games", "Practice games tried", "Try {n} different practice games", "practiceGames", [2, 4, 6, 10, 15, 20]),
  track("PRACTICE", "practice-days", "Days practised", "Practise on {n} different days", "practiceDays", [3, 7, 14, 30, 60, 100]),
  track("PRACTICE", "practice-streak", "Practice streak", "Practise {n} days in a row", "practiceStreak", [2, 3, 5, 7, 14, 30]),
  track("PRACTICE", "shadow-level", "Shadow level", "Train your Shadow Bot to level {n} (Amateur to Elite)", "shadowLevel", [1, 2, 3, 4, 5]),
  feat("PRACTICE", "iron-discipline", "Iron discipline", "Practise on every single day of a league season", "ironDiscipline", 150, { showpiece: true }),
  feat("PRACTICE", "early-bird", "Early bird", "Practise before 8am", "earlyBird", 20),
  feat("PRACTICE", "midnight-oil", "Midnight oil", "Practise after midnight", "midnightOil", 20),
  feat("PRACTICE", "weekend-grinder", "Weekend grinder", "Practise on both days of a weekend", "weekendGrinder", 20),
  feat("PRACTICE", "variety-pack", "Variety pack", "Play 5 different practice games in one day", "varietyPack", 30),
  feat("PRACTICE", "ton-up-session", "Ton-up session", "Hit three 180s in one practice session", "tonUpSession", 40),
  feat("PRACTICE", "new-year", "New year, new me", "Practise on New Year's Day", "newYear", 30),
  feat("PRACTICE", "long-session", "Long session", "Throw 300+ darts in one session", "longSession", 20),
  // Tracks added Nov 2026
  track("PRACTICE", "practice-wins", "Practice wins", "Win {n} practice games against a bot or a friend", "practiceWins", [5, 10, 25, 50, 100, 250]),
  track("PRACTICE", "practice-best-average", "Best practice average", "Average {n} or more in an X01 practice game (30+ darts)", "practiceBestAvg", [40, 50, 60, 70, 80, 90, 100]),
  // One track per game family: practice games played
  ...GAME_FAMILIES.map(f => track("PRACTICE", f.key, f.title, f.goal, `game:${f.key}`, [5, 10, 25, 50, 100, 250])),
  feat("PRACTICE", "big-day", "Big day", "Throw 500+ practice darts in one day", "bigDay", 30),
  feat("PRACTICE", "deadeye", "Deadeye", "Hit 10 checkouts in one practice game", "deadeye", 30),
  feat("PRACTICE", "ton-average", "Ton average", "Average 100+ in an X01 practice game (30+ darts)", "tonAverage", 60),
  feat("PRACTICE", "christmas-cracker", "Christmas cracker", "Practise on Christmas Day", "christmasPractice", 30),
  feat("PRACTICE", "party-animal", "Party animal", "Try 10 different party games", "partyAnimal", 30),
  season("PRACTICE", "season-practice-days", "Regular", "Practise on {n} different days this season", "seasonPracticeDays", [8]),
  season("PRACTICE", "season-practice-180s", "Max out", "Hit {n} practice 180s this season", "seasonPractice180s", [10]),
  season("PRACTICE", "season-practice-sessions", "Grinder", "Play {n} practice games this season", "seasonPracticeSessions", [20]),
  season("PRACTICE", "season-sharpshooter", "Sharpshooter", "Raise your practice checkout rate over last season", "seasonRateUp", [1]),
];

export const MASTER501_CATALOGUE: AchievementDef[] = [
  track("MASTER501", "m501-ladder", "Ladder climbed", "Clear round {n} of the Master-501 ladder", "m501Ladder", [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]),
  track("MASTER501", "m501-runs", "Runs completed", "Complete {n} Master-501 runs", "m501Runs", [5, 10, 25, 50, 100, 200]),
  track("MASTER501", "m501-wins", "Master-501 wins", "Win {n} Master-501 matches", "m501Wins", [1, 5, 10, 25, 50, 100]),
  track("MASTER501", "m501-run", "Winning run", "Win {n} Master-501 matches in a row", "m501Run", [2, 3, 5, 8, 12]),
  track("MASTER501", "m501-legs", "Legs won", "Win {n} Master-501 legs", "m501Legs", [10, 25, 50, 100, 250, 500]),
  track("MASTER501", "m501-tiers", "Tiers cleared", "Clear {n} Master-501 tiers", "m501Tiers", [2, 3, 4, 5]),
  feat("MASTER501", "m501-never-say-die", "Never say die", "Win a Master-501 match straight after losing three", "neverSayDie", 30),
  feat("MASTER501", "m501-flawless", "Flawless", "Win a best-of-5 without dropping a leg", "flawless", 30),
  feat("MASTER501", "m501-last-gasp", "Last gasp", "Win a match in the deciding leg", "lastGasp", 20),
  feat("MASTER501", "m501-clean-tier", "Clean tier", "Clear a tier without losing a match", "cleanTier", 60),
  feat("MASTER501", "m501-world-champion", "World champion", "Win the World Championship tier", "worldChampion", 150, { showpiece: true }),
  feat("MASTER501", "m501-speed-run", "Speed run", "Win three Master-501 rounds in one day", "speedRun", 30),
  feat("MASTER501", "m501-tier-jumper", "Tier jumper", "Clear two tiers within a week", "tierJumper", 40),
];

export const MODES_CATALOGUE: AchievementDef[] = [
  track("MODES", "board-curse-wins", "Board Curse wins", "Win {n} Board Curse matches", "bcWins", [1, 5, 10, 25, 50]),
  track("MODES", "board-curse-streak", "Endless streak", "Reach a {n}-run Endless streak", "bcStreak", [5, 10, 25, 50]),
  track("MODES", "board-curse-played", "Board Curse matches", "Play {n} Board Curse matches", "bcPlayed", [5, 10, 25, 50, 100]),
  feat("MODES", "curse-collector", "Curse collector", "Win Board Curse in 3 different formats", "curseCollector", 30),
  feat("MODES", "quick-clear", "Quick clear", "Clear a board in 12 visits or fewer", "quickClear", 40),
  feat("MODES", "both-sides", "Both sides", "Beat a bot and a local opponent in Board Curse", "bothSides", 20),
  track("MODES", "bosses-defeated", "Bosses defeated", "Defeat {n} bosses on the ladder", "bossesDefeated", [1, 2, 3, 4, 5, 6]),
  track("MODES", "boss-ascension", "Ascension", "Reach ascension {n} on any boss", "bossAscension", [1, 2]),
  track("MODES", "boss-attempts", "Boss fights", "Fight bosses {n} times", "bossAttempts", [5, 10, 25, 50, 100]),
  track("MODES", "boss-wins", "Boss wins", "Beat bosses {n} times", "bossWins", [3, 5, 10, 25, 50]),
  feat("MODES", "boss-regular", "Boss regular", "Fight every boss on the ladder at least once", "bossRegular", 30),
  feat("MODES", "first-time", "First time", "Beat a boss on your first attempt", "firstTime", 40),
  feat("MODES", "never-gave-up", "Never gave up", "Beat a boss after 5 or more attempts", "neverGaveUp", 30),
  feat("MODES", "boss-slayer", "Boss slayer", "Beat all six bosses at the top ascension", "bossSlayer", 150, { showpiece: true }),
  feat("MODES", "boss-clean-sweep", "Clean sweep", "Beat a boss with a clean sweep", "bossCleanSweep", 50),
  // Dice Darts (Graeme, 30 Dec 2026). `dice` keeps them off the page until its switch is on.
  track("MODES", "dice-games", "Dice Darts games", "Play {n} games of Dice Darts", "diceGames", [1, 5, 10, 25, 50, 100], { dice: true }),
  track("MODES", "dice-wins", "Dice Darts wins", "Win {n} Dice Darts matches against other players", "diceWins", [1, 5, 10, 25, 50], { dice: true }),
  track("MODES", "dice-sides", "Every side", "Roll {n} of the 18 different dice sides", "diceSides", [6, 10, 14, 16, 18], { dice: true }),
  track("MODES", "dice-daily", "Daily roller", "Play the Dice Darts daily challenge on {n} different days", "diceDays", [1, 3, 7, 14, 30], { dice: true }),
  feat("MODES", "dice-rainbow", "Full set", "Win a Dice Darts leg on the green, blue and red dice", "diceRainbow", 40, { dice: true }),
  feat("MODES", "dice-no-flights", "Look, no flights", "Win a Dice Darts leg on No Flights", "diceNoFlights", 40, { dice: true }),
  feat("MODES", "dice-kneel", "Take a knee", "Win a Dice Darts leg on Kneeling", "diceKneel", 30, { dice: true }),
  feat("MODES", "dice-bull", "Bullseye or bust", "Win a Dice Darts leg on Bullseye Only", "diceBull", 40, { dice: true }),
  feat("MODES", "dice-wrong-hand", "Wrong-hand wonder", "Hit a 180 with your off hand in Dice Darts", "diceWrongHand", 100, { dice: true }),
  feat("MODES", "dice-all-three", "Everything at once", "Win a Dice Darts leg with all three dice in play", "diceAllThree", 40, { dice: true }),
  feat("MODES", "dice-king", "Dice King", "Take the Dice King title", "diceKing", 30, { dice: true }),
  feat("MODES", "dice-long-reign", "Long live the king", "Defend the Dice King title 5 times in one reign", "diceLongReign", 60, { dice: true }),
  feat("MODES", "dice-top-day", "Top of the day", "Finish a day top of the Dice Darts daily challenge", "diceTopDay", 30, { dice: true }),
  feat("MODES", "dice-five-hundred", "Five hundred up", "Score 500 or more in a daily challenge", "diceFiveHundred", 40, { dice: true }),
];

/** Career mode, for bragging rights only: counted across all of a player's saves, never fed back into Career itself.
 *  Darts feats (180s, checkouts, averages, nine-darters) count only matches the player threw live, not simulated ones. */
export const CAREER_CATALOGUE: AchievementDef[] = [
  track("CAREER", "career-wins", "Pro Circuit", "Win {n} Career matches", "careerWins", [25, 100, 250, 500, 1000]),
  track("CAREER", "career-titles", "Silverware", "Win {n} Career titles", "careerTitles", [1, 5, 15, 30, 60]),
  track("CAREER", "career-majors", "Big Stage", "Win {n} Career Major titles", "careerMajors", [1, 3, 6, 10, 20]),
  track("CAREER", "career-180s", "Maximum Man", "Hit {n} 180s in live Career matches", "career180s", [10, 50, 150, 400, 1000]),
  track("CAREER", "career-ranking", "Climber", "Reach world ranking {n}", "careerBestRank", [64, 32, 16, 8, 1], { unit: "rank" }),
  track("CAREER", "career-seasons", "Long Haul", "Play {n} seasons on one save", "careerSeasons", [2, 4, 6, 10, 15]),
  feat("CAREER", "turning-pro", "Turning Pro", "Earn a Tour Card", "turningPro", 20),
  feat("CAREER", "second-chance", "Second Chance", "Lose your Tour Card, then win it back", "secondChance", 40),
  feat("CAREER", "maiden-title", "Maiden Title", "Win your first Career title", "maidenTitle", 20),
  feat("CAREER", "bridesmaid", "Bridesmaid", "Lose three finals before winning your first title", "bridesmaid", 30),
  feat("CAREER", "ton-plus-finish", "Ton-Plus Finish", "Check out 100 or more in a live Career match", "tonPlusFinish", 20),
  feat("CAREER", "big-fish", "Big Fish", "Check out 170 in a live Career match", "bigFish", 60),
  feat("CAREER", "hot-streak", "Hot Streak", "Win 10 Career matches in a row", "hotStreak", 40),
  feat("CAREER", "on-fire", "On Fire", "Average 100 or more in a live Career match", "onFire", 50),
  feat("CAREER", "perfection", "Perfection", "Throw a nine-darter in a live Career match", "perfection", 100, { secret: { hint: "Nine darts. That's all it takes." } }),
  feat("CAREER", "hall-of-famer", "Hall of Famer", "Get inducted into the Career Hall of Fame", "hallOfFamer", 60),
  feat("CAREER", "gold-watch", "Gold Watch", "Retire a save with at least one title", "goldWatch", 30),
  feat("CAREER", "world-champion", "World Champion", "Win the World Championship in Career", "worldChampion", 150, { showpiece: true }),
];

/** Items added in Nov 2026. The first sync that sees a key credits it from history (no coins, no notifications), as at launch;
 *  this list only seeds the record of which keys existed before, for databases that predate that record (see store.ts). */
export const ADDED_NOV_2026 = new Set<string>([
  "league-x01-wins", "league-cricket-wins", "league-darts", "league-170s", "burns-night", "st-andrews-day", "hogmanay", "bonfire-night", "trick-or-treat", "sweetheart", "leap-day", "lunch-break", "weekend-warrior", "three-peat", "season-matches", "doubles-stake-points", "double-header", "weekend-shift", "practice-wins", "practice-best-average", "big-day", "deadeye", "ton-average", "christmas-cracker", "party-animal", "season-practice-sessions", "m501-legs", "m501-tiers", "m501-never-say-die", "board-curse-played", "curse-collector", "boss-attempts", "boss-wins", "boss-regular",
  ...GAME_FAMILIES.map(f => f.key),
]);

export const CATALOGUE: AchievementDef[] = [...LEAGUE_CATALOGUE, ...TEAMS_CATALOGUE, ...PRACTICE_CATALOGUE, ...MASTER501_CATALOGUE, ...MODES_CATALOGUE, ...CAREER_CATALOGUE];

/** Metal for a track level: Diamond only when the track is complete; the levels before it are spread across
 *  Bronze, Silver, Gold and Platinum in order (a short track can skip a metal). */
export function metalFor(level: number, levels: number): Metal | null {
  if (level <= 0) return null;
  if (level >= levels) return "DIAMOND";
  const band = 1 + Math.floor(((level - 1) / (levels - 1)) * 4);
  return (["BRONZE", "SILVER", "GOLD", "PLATINUM"] as const)[Math.min(4, band) - 1];
}
/** Points for reaching track level `level` (1-based): grows with the level. */
export const levelPoints = (level: number) => 10 * level;
export const SEASON_GOAL_POINTS = 15;
export const goalText = (goal: string, n: number, unit?: TrackDef["unit"]) => goal.replace("{n}", unit === "rank" ? (n === 1 ? "No.1" : `top ${n}`) : n.toLocaleString("en-GB"));
/** A track's level and progress to the next one. A "rank" track counts down (a best ranking of 0 means none yet). */
export function trackLevel(d: TrackDef, value: number): { level: number; progress: number } {
  const rank = d.unit === "rank", meets = (t: number) => rank ? value > 0 && value <= t : value >= t;
  const level = d.levels.filter(meets).length, next = d.levels[level];
  if (next === undefined) return { level, progress: 1 };
  if (rank) { const prev = level > 0 ? d.levels[level - 1] : 2 * d.levels[0]; return { level, progress: value <= 0 ? 0 : Math.max(0, Math.min(1, (prev - value) / (prev - next))) }; }
  const prev = level > 0 ? d.levels[level - 1] : 0;
  return { level, progress: Math.max(0, Math.min(1, (value - prev) / (next - prev))) };
}

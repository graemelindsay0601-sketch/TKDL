import { sql } from "drizzle-orm";
import { fansForEffects } from "../fans/service.ts";
import { creatorSponsorPremium } from "../streaming/career-links.ts";
import { fanSponsorPremium } from "../fans/model.ts";
import { activeManager, managerInviteFor } from "../manager/state.ts";
import { hostedPrize, organiserTake, type HostedTerms } from "../hosting/model.ts";
import { boosted, commissionOn } from "../manager/model.ts";
import type { CareerExecutor } from "../database.ts";
import { CareerError } from "../service.ts";
import { stableUuid } from "../world/random.ts";
import type { InstanceRow, RootRow } from "../calendar/engine.ts";
import type { CalendarProviders, CalendarFinanceHooks } from "../calendar/providers.ts";
import type { DenialReason } from "../calendar/eligibility.ts";
import {
  FINANCE_VERSION, SUPPORTED_FINANCE_VERSIONS, FEE_PROFILES, FEE_OVERRIDES, PRIZE_PROFILES, PRIZE_PROFILES_V1,
  PRIZE_OVERRIDES, PRIZE_OVERRIDES_V1, REFUND_POLICIES,
  OFFER_LIFETIME_WEEKS, MAX_OFFERS_PER_EVALUATION, WEEKS, prizeForPosition, PRIZE_POTS, potPrize, POT_TYPICAL_FIELD, type FeeProfile, type PrizeProfile, type RefundPolicy,
} from "./config.ts";
import { post, InsufficientFundsError } from "./ledger.ts";
import { discountedTravelPence, eligibleTravelChoices, groupTrips, isWeeklyLeague, journey, leagueNightDays, priceTrip, travelBand, tripCost, tripCostForChoice,
  TRAVEL_CHOICE_LABELS, type Home, type TravelChoice } from "./travel.ts";
import {CURRENT_SPONSOR_DATABASE_VERSION,SUPPORTED_SPONSOR_DATABASE_VERSIONS,sponsorCatalogue,evaluateRequirement,tierRank,parseSponsorTerms,validateSponsorActivitySpecification,type CostType,type SponsorTerms,type SportingFacts,type SponsorTier} from "./sponsors.catalogue.ts";
import { conflicts, portfolioLimit, relationship } from "./portfolio.ts";
import { appendSponsorJourneyEvent, createSponsorInterest, createSponsorJourney, syncExpiredSponsorJourneys, type SponsorApproachSource } from "./sponsor-journey.ts";
import { guaranteeScheduleIssue, scheduleContractGuarantees } from "./sponsor-guarantees.ts";
import { cancelInactiveSponsorActivities, materializeSponsorActivities, sponsorActivityScheduleIssue } from "./sponsor-activities.ts";
import { packedRows } from "../packed-rows.ts";

const HUMAN = "HUMAN";
export const timeIndex = (season: number, week: number) => (season - 1) * WEEKS + week;
const fromIndex = (index: number) => ({ season: Math.floor((index - 1) / WEEKS) + 1, week: ((index - 1) % WEEKS) + 1 });

/** Factual inputs for sponsorship. A4 never computes rankings or Tour Cards. */
export interface SponsorFactsProvider { readonly id: string; facts(tx: CareerExecutor, root: RootRow): Promise<SportingFacts> }

// ------------------------------------------------------------------ profiles
export type EventFinanceProfile = { fee: FeeProfile; prize: PrizeProfile; refund: RefundPolicy; rankingEligible: boolean; financeVersion: number };
export function profileFor(
  event: Pick<InstanceRow, "definition_key" | "classification" | "snapshot"> & Partial<Pick<InstanceRow, "entrant_count" | "field_locked_at">>,
  financeVersion = FINANCE_VERSION,
): EventFinanceProfile {
  const refs = event.snapshot.profiles;
  // Your own tournament: the fee you set, and a pot of the players' fees (less your share) plus your top-up.
  const hosted = (event.snapshot as { hosted?: HostedTerms }).hosted;
  if (hosted) return { fee: { key: "fee:hosted", entryFeePence: hosted.feePence, basis: "PER_EVENT", refundPolicy: "local" },
    prize: hostedPrize(hosted, event.field_locked_at ? Number(event.entrant_count ?? 0) : Math.max(Number(event.entrant_count ?? 0), Math.round(hosted.fieldSize * 0.6))),
    refund: REFUND_POLICIES.local, rankingEligible: false, financeVersion };
  const fee = FEE_OVERRIDES[event.definition_key] ?? FEE_PROFILES[refs.entryFee];
  // Pot nights: the real field once it is locked, a typical turnout before.
  const pot = PRIZE_POTS[event.definition_key]
    ? potPrize(event.definition_key, event.field_locked_at ? Number(event.entrant_count ?? 0) : Math.max(Number(event.entrant_count ?? 0), POT_TYPICAL_FIELD)) : null;
  const prizeOverrides = financeVersion === 1 ? PRIZE_OVERRIDES_V1 : PRIZE_OVERRIDES;
  const prizeProfiles = financeVersion === 1 ? PRIZE_PROFILES_V1 : PRIZE_PROFILES;
  const prize = pot ?? prizeOverrides[event.definition_key] ?? prizeProfiles[refs.prize];
  if (!fee || !prize) throw new Error(`No finance profile for ${event.definition_key}`);
  // A4 provides the ranking-eligible money fact only; A5 decides what it means.
  return { fee, prize, refund: REFUND_POLICIES[fee.refundPolicy], rankingEligible: event.classification === "RANKING", financeVersion };
}

// ------------------------------------------------------------------ state / contract / coverage
export async function ensureFinanceState(tx: CareerExecutor, saveId: string) {
  await tx.execute(sql`INSERT INTO career_finance_state (career_save_id, finance_version, sponsor_database_version)
    SELECT ${saveId}, ${FINANCE_VERSION},
      CASE
        WHEN (settings_snapshot->>'sponsorDatabaseVersionAtCreation') ~ '^[1-9][0-9]*$'
          THEN (settings_snapshot->>'sponsorDatabaseVersionAtCreation')::integer
        WHEN event_database_version >= 5 THEN 3
        WHEN event_database_version >= 3 THEN 2
        ELSE 1
      END
    FROM career_saves WHERE id=${saveId}
    ON CONFLICT (career_save_id) DO NOTHING`);
  let row = (await tx.execute(sql`SELECT * FROM career_finance_state WHERE career_save_id = ${saveId}`)).rows[0];
  // Finance v2 changes only future amateur prize tables. Historical ledger rows,
  // entered-event costs, and already-snapshotted prize tables remain untouched.
  if (Number(row.finance_version) === 1 && FINANCE_VERSION === 2) {
    await tx.execute(sql`UPDATE career_finance_state SET finance_version = 2 WHERE career_save_id = ${saveId} AND finance_version = 1`);
    row = (await tx.execute(sql`SELECT * FROM career_finance_state WHERE career_save_id = ${saveId}`)).rows[0];
  }
  if (!(SUPPORTED_FINANCE_VERSIONS as readonly number[]).includes(Number(row.finance_version))
    || Number(row.finance_version) !== FINANCE_VERSION
    || !(SUPPORTED_SPONSOR_DATABASE_VERSIONS as readonly number[]).includes(Number(row.sponsor_database_version))) {
    throw new CareerError(409, "Career finance requires a version migration");
  }
}
export type ContractRow = { id: string; offer_id: string; sponsor_key: string; tier: SponsorTier; terms: SponsorTerms; start_season: number; start_week: number; end_season: number; end_week: number; status: string };
export async function activeContracts(tx: CareerExecutor, saveId: string): Promise<ContractRow[]> {
  const rows = (await tx.execute(sql`SELECT * FROM career_sponsor_contracts WHERE career_save_id = ${saveId} AND status = 'ACTIVE' ORDER BY id`)).rows as (Omit<ContractRow,"terms">&{terms:unknown})[];
  const validated=rows.map(row=>({...row,terms:parseSponsorTerms(row.terms)}));
  const order = ["PRIMARY_COMMERCIAL", "EQUIPMENT_PARTNER", "APPAREL_PARTNER", "SECONDARY_COMMERCIAL", "LOCAL_REGIONAL_PARTNER"];
  return validated.sort((a,b)=>order.indexOf(relationship(a.terms).slot)-order.indexOf(relationship(b.terms).slot)||a.id.localeCompare(b.id));
}
/** Compatibility/display representative only, never the financial portfolio. */
export const activeContract = async (tx: CareerExecutor, saveId: string) => (await activeContracts(tx,saveId))[0];

async function appendSponsorPaymentTimeline(
  tx: CareerExecutor,
  root: RootRow,
  contract: ContractRow,
  input: { ledgerEntryId: string; operationKey: string; headline: string; amountPence: number; category: string; season: number; week: number; details?: Record<string, unknown> },
) {
  const journey = (await tx.execute(sql`SELECT id FROM career_sponsor_journeys
    WHERE career_save_id = ${root.id} AND (signed_contract_id = ${contract.id} OR current_offer_id = ${contract.offer_id})
    ORDER BY CASE WHEN signed_contract_id = ${contract.id} THEN 0 ELSE 1 END, created_at DESC LIMIT 1`)).rows[0];
  if (!journey) return;
  await appendSponsorJourneyEvent(tx, root, {
    journeyId: String(journey.id),
    eventKey: `financial-payment:${input.ledgerEntryId}`,
    eventType: "FINANCIAL_PAYMENT",
    offerId: contract.offer_id,
    season: input.season,
    week: input.week,
    details: {
      headline: input.headline,
      summary: `${input.headline} — ${formatSponsorMoney(input.amountPence)}.`,
      amountPence: input.amountPence,
      currency: "GBP",
      category: input.category,
      ledgerEntryId: input.ledgerEntryId,
      operationKey: input.operationKey,
      sponsorKey: contract.sponsor_key,
      contractId: contract.id,
      ...input.details,
    },
  });
}

function formatSponsorMoney(amountPence: number) {
  return `£${(amountPence / 100).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/**
 * Pay only accepted guarantee instalments due on this exact Career date.
 * The immutable A4 ledger operation key is the retry authority; the sponsor
 * timeline entry is created in the same transaction and only after a new
 * ledger row was posted.
 */
export async function postDueGuaranteedPayments(
  tx: CareerExecutor,
  root: RootRow,
  contracts: ContractRow[],
  season: number,
  week: number,
) {
  let postedCount = 0;
  for (const contract of contracts) {
    const { payments } = scheduleContractGuarantees(contract);
    for (const payment of payments) {
      if (payment.season !== season || payment.week !== week) continue;
      const signing = payment.cadence === "ON_SIGNING";
      const headline = signing
        ? `${contract.terms.displayName} guaranteed signing payment`
        : `${contract.terms.displayName} guaranteed payment ${payment.installment}/${payment.installments}`;
      const posted = await post(tx, root, {
        operationKey: payment.operationKey,
        category: "SPONSOR_GUARANTEED_PAYMENT",
        amountPence: payment.amountPence,
        reason: headline,
        season: payment.season,
        week: payment.week,
        contractId: contract.id,
        detail: {
          sponsorKey: contract.sponsor_key,
          cadence: payment.cadence,
          termIndex: payment.termIndex,
          installment: payment.installment,
          installments: payment.installments,
          scheduledSeason: payment.season,
          scheduledWeek: payment.week,
        },
      });
      if (!posted.created) continue;
      postedCount += 1;
      await appendSponsorPaymentTimeline(tx, root, contract, {
        ledgerEntryId: posted.row.id,
        operationKey: payment.operationKey,
        headline,
        amountPence: payment.amountPence,
        category: "SPONSOR_GUARANTEED_PAYMENT",
        season: payment.season,
        week: payment.week,
        details: {
          cadence: payment.cadence,
          installment: payment.installment,
          installments: payment.installments,
        },
      });
    }
  }
  return postedCount;
}

type CoverageUsage = Map<number, number>;
async function coverageUsage(tx: CareerExecutor, saveId: string, contract: ContractRow | undefined, season: number): Promise<CoverageUsage> {
  if (!contract) return new Map();
  return new Map((await tx.execute(sql`SELECT (detail->>'coverageRule')::int AS rule, COALESCE(SUM(sponsor_covered_pence), 0)::bigint AS used
    FROM career_finance_entries WHERE career_save_id = ${saveId} AND contract_id = ${contract.id} AND season = ${season} AND detail ? 'coverageRule'
    GROUP BY 1`)).rows.map(r => [Number(r.rule), Number(r.used)]));
}
/** Generic coverage: first matching rule by order; percent, per-event cap and season cap. Mutates usage. */
export function applyCoverage(contract: ContractRow | undefined, usage: CoverageUsage, costType: CostType, circuit: string, grossPence: number) {
  if (!contract || grossPence <= 0) return { covered: 0, rule: null as number | null };
  const rules = contract.terms.coverage;
  const index = rules.findIndex(r => r.costTypes.includes(costType) && (r.circuits === null || r.circuits.includes(circuit)));
  if (index < 0) return { covered: 0, rule: null };
  const rule = rules[index];
  let covered = Math.floor(grossPence * rule.percent / 100);
  if (rule.perEventCapPence !== null) covered = Math.min(covered, rule.perEventCapPence);
  if (rule.seasonCapPence !== null) covered = Math.min(covered, Math.max(0, rule.seasonCapPence - (usage.get(index) ?? 0)));
  usage.set(index, (usage.get(index) ?? 0) + covered);
  return { covered, rule: index };
}
export type CoveragePortfolio = { contracts: ContractRow[]; usage: Map<string,CoverageUsage> };
async function loadCoveragePortfolio(tx:CareerExecutor,saveId:string,season:number):Promise<CoveragePortfolio> {
  const contracts=await activeContracts(tx,saveId);
  const usage=new Map<string,CoverageUsage>();
  for(const c of contracts) usage.set(c.id,await coverageUsage(tx,saveId,c,season));
  return {contracts,usage};
}
function clonePortfolio(p:ContractRow|CoveragePortfolio|undefined) {
  return p && "contracts" in p ? {...p,usage:new Map([...p.usage].map(([id,u])=>[id,new Map(u)]))} : p;
}
/** Non-stacking best legitimate coverage, deterministic ties; one A4 attribution per cost. */
export function portfolioCoverage(p:ContractRow|CoveragePortfolio|undefined,usage:CoverageUsage,type:CostType,circuit:string,gross:number) {
  if (!p || !("contracts" in p)) return {...applyCoverage(p,usage,type,circuit,gross),contractId:p?.id??null};
  const choices=p.contracts.map(c=>({c,result:applyCoverage(c,new Map(p.usage.get(c.id)),type,circuit,gross)}))
    .sort((a,b)=>b.result.covered-a.result.covered||a.c.id.localeCompare(b.c.id));
  const best=choices[0]; if(!best||best.result.covered===0)return {covered:0,rule:null,contractId:null};
  const actual=applyCoverage(best.c,p.usage.get(best.c.id)!,type,circuit,gross);
  return {...actual,contractId:best.c.id};
}

// ------------------------------------------------------------------ estimates
const primaryOf = (siblings: readonly InstanceRow[]) => [...siblings].sort((a, b) => (a.series_day ?? 0) - (b.series_day ?? 0) || a.start_day - b.start_day)[0];
export function estimateUnit(home: Home, siblings: readonly InstanceRow[], contract: ContractRow | CoveragePortfolio | undefined, usage: CoverageUsage, travelChoice: TravelChoice = "AUTO") {
  const primary = primaryOf(siblings);
  const profile = profileFor(primary);
  const feeGross = profile.fee.basis === "PER_SERIES" ? profile.fee.entryFeePence : profile.fee.entryFeePence * siblings.length;
  const start = Math.min(...siblings.map(e => e.start_day)), end = Math.max(...siblings.map(e => e.end_day));
  const band = travelBand(home, primary);
  const j = journey(home, primary);
  const rawTrip = travelChoice === "AUTO" ? priceTrip(band, siblings, start, end, j.miles, j.sea)
    : tripCostForChoice(band, end - start + 1, j.miles, j.sea, travelChoice);
  const trip={...rawTrip,travelPence:discountedTravelPence(rawTrip.travelPence,home)};
  const scratch = new Map(usage);
  const copy=clonePortfolio(contract);
  const fee = portfolioCoverage(copy, scratch, "ENTRY_FEE", primary.circuit, feeGross);
  const travel = portfolioCoverage(copy, scratch, "TRAVEL", primary.circuit, trip.travelPence);
  const accommodation = portfolioCoverage(copy, scratch, "ACCOMMODATION", primary.circuit, trip.accommodationPence);
  const tripPlayer = trip.travelPence - travel.covered + trip.accommodationPence - accommodation.covered;
  return { primary, profile, band, nights: trip.nights, entryFeeGrossPence: feeGross, entryFeeCoveredPence: fee.covered, entryFeePlayerPence: feeGross - fee.covered,
    travelGrossPence: trip.travelPence, travelCoveredPence: travel.covered, accommodationGrossPence: trip.accommodationPence, accommodationCoveredPence: accommodation.covered,
    estimatedTripPlayerPence: tripPlayer, estimatedPlayerCostPence: feeGross - fee.covered + tripPlayer, travelChoice };
}
/** Money promised to entered-but-not-yet-travelled events (conservative standalone estimates). */
export async function reservedPence(tx: CareerExecutor, saveId: string) {
  return Number((await tx.execute(sql`SELECT COALESCE(SUM(estimated_trip_pence), 0)::bigint AS r FROM career_event_finance WHERE career_save_id = ${saveId} AND status = 'ENTERED'`)).rows[0].r);
}

// ------------------------------------------------------------------ sporting facts (A3 facts + A3/A5 status provider)
/**
 * Best human finishing position per circuit, for sponsor `circuitFinish` requirements.
 * A6.5 fix (found by the grind validation): a QUALIFIER is an entry route into a circuit's
 * event, not a finish in that circuit. Reaching the final of the amateur Open Championship
 * Qualifier (circuit MAJOR) must not count as "top 2 at a Major", which unlocked the ELITE
 * sponsor (£50,000 signing bonus) for amateurs. Q-School is the exception: its qualifier
 * events ARE the circuit.
 */
export async function humanBestFinishByCircuit(tx: CareerExecutor, saveId: string): Promise<Record<string, number>> {
  return Object.fromEntries((await tx.execute(sql`SELECT i.circuit, MIN(r.finishing_position)::int AS best FROM career_event_results r
    JOIN career_event_instances i ON i.career_save_id = r.career_save_id AND i.id = r.event_id WHERE r.career_save_id = ${saveId} AND r.participant_key = ${HUMAN}
      AND (i.classification <> 'QUALIFIER' OR i.circuit = 'Q_SCHOOL') GROUP BY 1`)).rows.map(r => [String(r.circuit), Number(r.best)]));
}
export function defaultFactsProvider(calendarProviders: CalendarProviders): SponsorFactsProvider {
  return {
    id: "A4_DEFAULT_A3_RESULTS",
    async facts(tx, root) {
      const titles = Number((await tx.execute(sql`SELECT COUNT(*)::int AS n FROM career_event_results WHERE career_save_id = ${root.id} AND participant_key = ${HUMAN} AND is_champion`)).rows[0].n);
      const best = await humanBestFinishByCircuit(tx, root.id);
      const qualifications = (await tx.execute(sql`SELECT DISTINCT target_key FROM career_qualification_entitlements WHERE career_save_id = ${root.id} AND recipient_key = ${HUMAN}`)).rows.map(r => String(r.target_key));
      const status = calendarProviders.sportingStatus.human(root);
      const ranking = calendarProviders.sportingStatus.rankings(HUMAN)["pro-world"];
      const hasClubFixtures = Boolean((await tx.execute(sql`SELECT to_regclass('career_club_fixtures') IS NOT NULL AS ok`)).rows[0]?.ok);
      const teamRecord = hasClubFixtures
        ? (await tx.execute(sql`SELECT COUNT(*)::int AS appearances,
            COUNT(*) FILTER (WHERE r->'humanMatch'->>'won'='true')::int AS wins
          FROM career_club_fixtures f CROSS JOIN LATERAL jsonb_array_elements(f.rubbers) r
          WHERE f.career_save_id=${root.id} AND f.status='COMPLETED'
            AND r->'humanMatch'->>'status'='PLAYED'`)).rows[0]
        : null;
      return { careerStarted: true, titles, bestFinishByCircuit: best, qualifications,
        professionalStatus: status.professionalStatus, tourCard: status.tourCard, worldRanking: ranking ?? null,
        localTeamRecord: { appearances: Number(teamRecord?.appearances ?? 0), wins: Number(teamRecord?.wins ?? 0) } };
    },
  };
}

// ------------------------------------------------------------------ sponsor offers / contracts
export type OfferRow = { id: string; sponsor_key: string; tier: SponsorTier; kind: string; terms: SponsorTerms; source: Record<string,unknown>; status: string; expires_season: number; expires_week: number; offered_season: number; offered_week: number };
function contractEnd(terms: SponsorTerms, season: number, week: number) {
  if (terms.duration.kind === "REMAINDER_OF_SEASON") return { season, week: WEEKS };
  return fromIndex(timeIndex(season, week) + terms.duration.seasons * WEEKS - 1);
}
async function syncSponsorCache(tx: CareerExecutor, saveId: string) {
  const active = await activeContract(tx, saveId);
  await tx.execute(sql`UPDATE career_saves SET sponsor = ${active ? active.terms.displayName : null} WHERE id = ${saveId}`);
}
async function recordContractConclusion(tx:CareerExecutor,root:RootRow,contractId:string,status:"COMPLETED"|"EXPIRED"|"TERMINATED",reason:string,season:number,week:number){
  const journey=(await tx.execute(sql`SELECT id FROM career_sponsor_journeys
    WHERE career_save_id=${root.id} AND signed_contract_id=${contractId} ORDER BY created_at DESC LIMIT 1`)).rows[0];
  if(!journey)return;
  await appendSponsorJourneyEvent(tx,root,{
    journeyId:String(journey.id),eventKey:`contract-concluded:${contractId}`,
    eventType:"CONTRACT_CONCLUDED",season,week,
    details:{contractId,status,reason,headline:status==="COMPLETED"?"Partnership term completed":"Partnership concluded",
      summary:status==="COMPLETED"?"The agreed partnership term has ended. Completed history and earnings remain recorded.":`The agreement ended (${reason.toLowerCase().replaceAll("_"," ")}). Completed history and earnings remain recorded.`},
  });
}
/** Renewal raise for titles won during a deal: 10% a title, up to 50%. */
export const renewalRaise = (titles: number) => Math.min(0.5, Math.max(0, titles) * 0.1);
/** Loyalty raise: 5% for each term served with the sponsor, up to 25%. */
export const loyaltyRaise = (termsServed: number) => Math.min(0.25, Math.max(0, termsServed) * 0.05);
/** Loyalty bonus on renewal: half the sponsor's signing fee after one term, the full fee from two. */
export const loyaltyBonus = (signingFeePence: number, termsServed: number) => Math.round(Math.max(0, signingFeePence) * Math.min(1, Math.max(0, termsServed) * 0.5));
/**
 * The deal's money terms after a renewal raise: each amount is the sponsor's standard amount raised by `raise`, or what
 * the deal already pays if that is more (a negotiated deal keeps its gains; raises never compound). Coverage and duties
 * are unchanged. Without the standard terms the deal renews as it is.
 */
export function raisedRenewalTerms(terms: SponsorTerms, raise: number, standard: SponsorTerms | null = terms): SponsorTerms {
  const next = structuredClone(terms);
  if (!raise || !standard) return next;
  const up = (current: number, base: number | undefined) => base === undefined ? current : Math.max(current, Math.round(base * (1 + raise)));
  if (next.contractFoundation) next.contractFoundation.guaranteedPayments = next.contractFoundation.guaranteedPayments
    .map((g, i) => ({ ...g, amountPence: up(g.amountPence, standard.contractFoundation?.guaranteedPayments[i]?.amountPence) }));
  if (next.eventPayment) next.eventPayment = { ...next.eventPayment, amountPence: up(next.eventPayment.amountPence, standard.eventPayment?.amountPence) };
  next.performanceBonuses = next.performanceBonuses.map(b => ({ ...b, amountPence: up(b.amountPence, standard.performanceBonuses.find(x => x.key === b.key)?.amountPence) }));
  return next;
}
/** Terms served with a sponsor: completed deals plus the one ending now. */
async function termsServedWith(tx: CareerExecutor, saveId: string, sponsorKey: string) {
  return 1 + Number((await tx.execute(sql`SELECT COUNT(*)::int AS n FROM career_sponsor_contracts
    WHERE career_save_id = ${saveId} AND sponsor_key = ${sponsorKey} AND status = 'COMPLETED'`)).rows[0]?.n ?? 0);
}
async function titlesSince(tx: CareerExecutor, saveId: string, season: number, week: number) {
  return Number((await tx.execute(sql`SELECT COUNT(*)::int AS n FROM career_event_results r JOIN career_event_instances i ON i.career_save_id = r.career_save_id AND i.id = r.event_id
    WHERE r.career_save_id = ${saveId} AND r.participant_key = ${HUMAN} AND r.is_champion
      AND (i.season > ${season} OR (i.season = ${season} AND i.end_week >= ${week}))`)).rows[0]?.n ?? 0);
}
/** Signing money for a contract: a signing bonus, or on a renewal a loyalty bonus. Once per contract. */
async function postSigningMoney(tx: CareerExecutor, root: RootRow, contractId: string, kind: string, terms: SponsorTerms, sponsorKey: string, offerId: string, season: number, week: number) {
  const renewal = kind === "RENEWAL";
  await post(tx, root, { operationKey: `sponsor-signing:${contractId}`, category: "SPONSOR_SIGNING_BONUS", amountPence: terms.signingBonusPence,
    reason: renewal ? `${terms.displayName} loyalty bonus (renewal)` : `${terms.displayName} signing bonus`,
    season, week, contractId, detail: { sponsorKey, offerId, ...(renewal ? { loyalty: true } : {}) } });
}
async function insertOffer(tx: CareerExecutor, root: RootRow, operationKey: string, kind: "NEW" | "RENEWAL", baseTerms: SponsorTerms, baseSource: Record<string, unknown>, season: number, week: number, expiry?: {season:number;week:number}) {
  const expires = expiry ?? fromIndex(timeIndex(season, week) + OFFER_LIFETIME_WEEKS);
  // Player database v7: a big following earns a bigger signing bonus (up to +50%, rounded to £10); recorded on the offer.
  const fans = await fansForEffects(tx, root.id), premium = fans === null ? 0 : fanSponsorPremium(fans);
  const fanTerms0 = premium > 0 ? { ...baseTerms, signingBonusPence: Math.round(baseTerms.signingBonusPence * (1 + premium) / 1000) * 1000 } : baseTerms;
  const fanSource0 = premium > 0 ? { ...baseSource, fanPremium: { fans, premium, baseSigningBonusPence: baseTerms.signingBonusPence } } : baseSource;
  // Darts sponsors notice a big DartCast channel too: a creator premium on the signing bonus from Partner up (recorded on the offer).
  const creator = await creatorSponsorPremium(tx, root.id);
  const fanTerms = creator && fanTerms0.signingBonusPence > 0
    ? { ...fanTerms0, signingBonusPence: Math.round(fanTerms0.signingBonusPence * (1 + creator.premium) / 1000) * 1000 } : fanTerms0;
  const fanSource = fanTerms !== fanTerms0 ? { ...fanSource0, creatorPremium: { ...creator, beforePence: fanTerms0.signingBonusPence } } : fanSource0;
  // Your manager negotiates a bigger signing bonus on top (recorded on the offer, like the fan premium).
  const manager = await activeManager(tx, root.id);
  const terms = manager && fanTerms.signingBonusPence > 0 ? { ...fanTerms, signingBonusPence: boosted(fanTerms.signingBonusPence, manager.signingBonusBoost) } : fanTerms;
  // The offer carries the manager who brought it: they take their cut of this deal's payments (see ledger post).
  const source = !manager ? fanSource : { ...fanSource, manager: { key: manager.key, contractId: manager.contractId },
    ...(terms !== fanTerms ? { managerPremium: { managerKey: manager.key, boost: manager.signingBonusBoost, beforePence: fanTerms.signingBonusPence } } : {}) };
  const result = await tx.execute(sql`INSERT INTO career_sponsor_offers (career_save_id, id, operation_key, sponsor_key, sponsor_database_version, tier, kind, terms, source,
      offered_season, offered_week, expires_season, expires_week, status)
    VALUES (${root.id}, ${stableUuid(root.world_seed, terms.sponsorDatabaseVersion, "sponsor-offer", operationKey)}, ${operationKey}, ${terms.sponsorKey}, ${terms.sponsorDatabaseVersion},
      ${terms.tier}, ${kind}, ${JSON.stringify(terms)}::jsonb, ${JSON.stringify(source)}::jsonb, ${season}, ${week}, ${expires.season}, ${expires.week}, 'AVAILABLE')
    ON CONFLICT DO NOTHING RETURNING id`);
  return result.rows.length > 0;
}
/**
 * Deterministic, idempotent offer generation from factual inputs. No randomness:
 * every sponsor whose offer requirement is KNOWN-true, ranked above the current
 * contract, without an open offer and not declined/expired this season; highest
 * tier first, key order, at most MAX_OFFERS_PER_EVALUATION. Operation keys make
 * re-evaluation of the same trigger a no-op.
 */
export async function evaluateOffers(
  tx: CareerExecutor,
  root: RootRow,
  facts: SportingFacts,
  triggerKey: string,
  season: number,
  week: number,
  approachSource?: SponsorApproachSource,
) {
  const active = await activeContracts(tx, root.id);
  const version=(await tx.execute(sql`SELECT sponsor_database_version FROM career_finance_state WHERE career_save_id=${root.id}`)).rows[0];
  const offers = (await tx.execute(sql`SELECT sponsor_key, status, offered_season FROM career_sponsor_offers WHERE career_save_id = ${root.id}`)).rows;
  const blocked = new Set(offers.filter(o => o.status === "AVAILABLE" || (["DECLINED","EXPIRED","ACCEPTED","COUNTERED","WITHDRAWN"].includes(String(o.status)) && Number(o.offered_season) === season)).map(o => String(o.sponsor_key)));
  // A sponsor that let you go because your results fell short comes back only once you meet what it asked of you to
  // stay (its retention requirement), not straight away with a fresh signing fee.
  const dropped = (await tx.execute(sql`SELECT sponsor_key, terms, end_reason FROM career_sponsor_contracts WHERE career_save_id = ${root.id}
    AND end_reason IN ('RETENTION_REQUIREMENT_NOT_MET', 'RENEWAL_REQUIREMENT_NOT_MET')`)).rows;
  for (const row of dropped) {
    const terms = parseSponsorTerms(row.terms);
    const asked = row.end_reason === "RETENTION_REQUIREMENT_NOT_MET" ? terms.retentionRequirement ?? terms.renewalRequirement : terms.renewalRequirement;
    if (asked && evaluateRequirement(asked, facts) !== true) blocked.add(String(row.sponsor_key));
  }
  const catalogue = sponsorCatalogue(Number(version?.sponsor_database_version??1));
  const candidates = catalogue
    .filter(d => evaluateRequirement(d.offerRequirement, facts) === true)
    .filter(d => !active.some(c=>c.sponsor_key===d.key))
    .filter(d => !d.terms.geographicPreference || d.terms.geographicPreference===root.settings_snapshot?.homeLocality)
    .filter(d => {const replacing=conflicts(d.terms,active);return replacing.length>0 || active.length<portfolioLimit(facts);})
    .filter(d => !blocked.has(d.key))
    .sort((a, b) => tierRank(b.terms.tier) - tierRank(a.terms.tier) || (a.key < b.key ? -1 : 1))
    .slice(0, MAX_OFFERS_PER_EVALUATION + ((await activeManager(tx, root.id))?.extraOffers ?? 0));
  const created: string[] = [];
  for (const d of candidates) {
    const operationKey = `offer:${triggerKey}:${d.key}`;
    const affected = conflicts(d.terms, active);
    const isRival = affected.length > 0 || active.length >= portfolioLimit(facts);
    if (await insertOffer(tx, root, operationKey, "NEW", structuredClone(d.terms),
      { trigger: triggerKey, facts, offerClass:isRival?"RIVAL":"NEW", competingContractIds:affected,
        ...(approachSource ? { approachSource } : {}) }, season, week)) {
      created.push(d.key);
      const offerId = (await tx.execute(sql`SELECT id FROM career_sponsor_offers WHERE career_save_id = ${root.id} AND operation_key = ${operationKey}`)).rows[0]?.id;
      if (offerId) {
        const journeySource: SponsorApproachSource = approachSource ?? {
          kind: "SPORTING_ELIGIBILITY", triggerKey, season, week, facts: structuredClone(facts),
          offerRequirement: structuredClone(d.offerRequirement),
        };
        await createSponsorJourney(tx, root, { offerId: String(offerId), operationKey: `journey:${offerId}`, terms: structuredClone(d.terms), source: journeySource });
      }
    }
  }

  // A real completed result can draw exploratory interest without granting an
  // offer. Keep it separate from A4 eligibility and create at most one per
  // result; replaying a result that already produced an approach is a no-op.
  if (approachSource?.kind === "RESULT" && created.length === 0) {
    const sourceAlreadyRecorded = (await tx.execute(sql`SELECT 1 FROM career_sponsor_journey_events
      WHERE career_save_id = ${root.id} AND details->'source'->>'eventId' = ${approachSource.eventId} LIMIT 1`)).rows.length > 0;
    if (!sourceAlreadyRecorded) {
      const existingInterests = new Set((await tx.execute(sql`SELECT sponsor_key FROM career_sponsor_journeys
        WHERE career_save_id = ${root.id} AND status = 'INTEREST'`)).rows.map(row => String(row.sponsor_key)));
      const interestBands: Record<SponsorTier, { circuits: readonly string[]; maxPosition: number }> = {
        LOCAL: { circuits: ["GRASSROOTS", "COUNTY", "REGIONAL"], maxPosition: 8 },
        REGIONAL: { circuits: ["REGIONAL", "NATIONAL_AMATEUR", "CHALLENGER", "VAULT"], maxPosition: 16 },
        PROFESSIONAL: { circuits: ["PRO_CIRCUIT", "EUROPEAN_SERIES", "WORLD_SERIES"], maxPosition: 16 },
        ELITE: { circuits: ["MAJOR", "WORLD_CHAMPIONSHIP"], maxPosition: 8 },
      } as const;
      const prospect = catalogue
        .filter(d => evaluateRequirement(d.offerRequirement, facts) === false)
        .filter(d => !existingInterests.has(d.key) && !blocked.has(d.key) && !active.some(contract => contract.sponsor_key === d.key))
        .filter(d => !d.terms.geographicPreference || d.terms.geographicPreference === root.settings_snapshot?.homeLocality)
        .filter(d => conflicts(d.terms, active).length > 0 || active.length < portfolioLimit(facts))
        .filter(d => {
          const band = interestBands[d.terms.tier];
          return band.circuits.includes(approachSource.circuit)
            && approachSource.finishingPosition <= band.maxPosition
            && approachSource.classification?.toUpperCase() !== "QUALIFIER";
        })
        .sort((a, b) => tierRank(b.terms.tier) - tierRank(a.terms.tier) || (a.key < b.key ? -1 : 1))[0];
      if (prospect) await createSponsorInterest(tx, root, { terms: structuredClone(prospect.terms), source: approachSource });
    }
  }
  return created;
}

/** Insert a negotiated revision through A4's authoritative offer table. */
export async function createSponsorOfferRevision(
  tx: CareerExecutor,
  root: RootRow,
  input: { currentOfferId: string; operationKey: string; terms: SponsorTerms; source: Record<string, unknown>; season: number; week: number },
) {
  const existing = (await tx.execute(sql`SELECT id, status FROM career_sponsor_offers
    WHERE career_save_id = ${root.id} AND operation_key = ${input.operationKey}`)).rows[0];
  if (existing) {
    if (existing.status !== "AVAILABLE") throw new CareerError(409, "This negotiated offer revision is no longer available");
    return String(existing.id);
  }
  const current = (await tx.execute(sql`SELECT * FROM career_sponsor_offers
    WHERE career_save_id = ${root.id} AND id = ${input.currentOfferId} FOR UPDATE`)).rows[0];
  if (!current) throw new CareerError(404, "Sponsor offer not found");
  if (current.status !== "AVAILABLE") throw new CareerError(409, "This sponsor offer is no longer available");
  if (current.sponsor_key !== input.terms.sponsorKey || Number(current.sponsor_database_version) !== input.terms.sponsorDatabaseVersion) {
    throw new CareerError(409, "Negotiated terms do not match the sponsor offer");
  }
  if (timeIndex(Number(current.expires_season), Number(current.expires_week)) < timeIndex(input.season, input.week)) {
    throw new CareerError(409, "Sponsor offer has expired");
  }
  const offerId = stableUuid(root.world_seed, Number(current.sponsor_database_version), "sponsor-offer", input.operationKey);
  await tx.execute(sql`UPDATE career_sponsor_offers SET status = 'COUNTERED', status_reason = 'NEGOTIATED_REVISION', resolved_at = NOW()
    WHERE career_save_id = ${root.id} AND id = ${input.currentOfferId} AND status = 'AVAILABLE'`);
  const inserted = await tx.execute(sql`INSERT INTO career_sponsor_offers
    (career_save_id, id, operation_key, sponsor_key, sponsor_database_version, tier, kind, terms, source,
     offered_season, offered_week, expires_season, expires_week, status)
    VALUES (${root.id}, ${offerId}, ${input.operationKey}, ${input.terms.sponsorKey}, ${input.terms.sponsorDatabaseVersion},
      ${input.terms.tier}, ${current.kind}, ${JSON.stringify(input.terms)}::jsonb, ${JSON.stringify(input.source)}::jsonb,
      ${input.season}, ${input.week}, ${current.expires_season}, ${current.expires_week}, 'AVAILABLE')
    ON CONFLICT DO NOTHING RETURNING id`);
  if (inserted.rows.length) return String(inserted.rows[0].id);
  const duplicate = (await tx.execute(sql`SELECT id, status FROM career_sponsor_offers
    WHERE career_save_id = ${root.id} AND operation_key = ${input.operationKey}`)).rows[0];
  if (duplicate?.status === "AVAILABLE") return String(duplicate.id);
  throw new CareerError(409, "Could not create the negotiated sponsor offer");
}

/** Why an offer cannot be signed now. Codes are stable; messages are the signing endpoint's 409 text. */
export type OfferAcceptanceBlock = { code:
  | "EXPIRED" | "UNSUPPORTED_GUARANTEE" | "RENEWAL_CANNOT_REPLACE" | "RENEWAL_LINK_INVALID" | "REPLACEMENT_NOT_OWNED"
  | "REPLACEMENT_NOT_RELEASABLE" | "EXCLUSIVITY_CONFLICT" | "REQUIREMENT_UNMET" | "LOCALITY_MISMATCH" | "INVALID_ACTIVITY_CLAUSES"
  | "FUTURE_TERM_CONFLICT" | "PORTFOLIO_FULL" | "ACTIVITY_SCHEDULE_UNAVAILABLE"; message: string };
/** Blocks the player can clear in the offer card by choosing contracts to replace. */
export const REPLACEMENT_RESOLVABLE_BLOCKS: ReadonlySet<OfferAcceptanceBlock["code"]> = new Set(["EXCLUSIVITY_CONFLICT", "PORTFOLIO_FULL"]);

/**
 * Read-only: every rule acceptOffer enforces for an AVAILABLE offer, in the same order.
 * acceptOffer refuses exactly when this returns a block, so Sponsor HQ can show an offer's
 * real signability. `listing` evaluates the offer as the card presents it: the contracts it
 * conflicts with are assumed replaced (the card asks for that explicitly), and replacement-
 * resolvable blocks are reported with their code so the card's replacement controls apply.
 */
export async function assessOfferAcceptance(tx: CareerExecutor, root: RootRow, offer: OfferRow, season: number, week: number,
  options:{replaceContractIds?:string[];facts?:SportingFacts;previous?:ContractRow[];listing?:boolean}={}) {
  const block = (code: OfferAcceptanceBlock["code"], message: string) => ({ ok: false as const, block: { code, message } });
  if (timeIndex(offer.expires_season, offer.expires_week) < timeIndex(season, week)) return block("EXPIRED", "Sponsor offer has expired");
  const unsupportedGuarantees = (offer.terms.contractFoundation?.guaranteedPayments ?? [])
    .map((payment, index) => ({ index, reason: guaranteeScheduleIssue(payment.cadence, payment.installments, payment.amountPence) }))
    .filter((item): item is { index: number; reason: string } => item.reason !== null);
  if (unsupportedGuarantees.length) {
    const first = unsupportedGuarantees[0];
    return block("UNSUPPORTED_GUARANTEE", `Guaranteed payment ${first.index + 1} cannot be scheduled: ${first.reason}`);
  }
  const previous = options.previous ?? await activeContracts(tx, root.id);
  const replacements=new Set(options.listing&&offer.kind!=="RENEWAL"?conflicts(offer.terms,previous):options.replaceContractIds??[]);
  let renewalPrevious:ContractRow|undefined,scheduledStart={season,week};
  if(offer.kind==="RENEWAL"){
    if(replacements.size)return block("RENEWAL_CANNOT_REPLACE","A renewal cannot replace or end its current agreement early");
    const previousId=String(offer.source?.previousContractId??"");
    renewalPrevious=(await tx.execute(sql`SELECT * FROM career_sponsor_contracts WHERE career_save_id=${root.id} AND id=${previousId}`)).rows[0] as ContractRow|undefined;
    if(!renewalPrevious||renewalPrevious.sponsor_key!==offer.sponsor_key||!["ACTIVE","COMPLETED"].includes(renewalPrevious.status))
      return block("RENEWAL_LINK_INVALID","The agreement linked to this renewal is no longer valid");
    const renewalStart=timeIndex(renewalPrevious.end_season,renewalPrevious.end_week)+1;
    const effectiveStart=renewalPrevious.status==="ACTIVE"?renewalStart:timeIndex(season,week);
    scheduledStart=fromIndex(effectiveStart);
  }
  if ([...replacements].some(id=>!previous.some(c=>c.id===id)))return block("REPLACEMENT_NOT_OWNED","Replacement must name an active owned contract");
  for(const contract of previous.filter(candidate=>replacements.has(candidate.id))){
    const release=contract.terms.contractFoundation?.releaseClause;
    // Listing too: an offer is only shown as signable-by-swap when the deal it would replace can really be ended now.
    if(release?.playerNoticeWeeks!==0||release?.buyoutPence!==0)
      return block("REPLACEMENT_NOT_RELEASABLE",options.listing
        ?`You'd have to drop ${contract.terms.displayName??"a current sponsor"}, and that deal can't be ended early. It runs to season ${contract.end_season}, week ${contract.end_week}.`
        :"This active contract has no supported immediate, no-cost release. The rival offer cannot replace it.");
  }
  const remaining=previous.filter(c=>!replacements.has(c.id)&&c.id!==renewalPrevious?.id), incompatible=conflicts(offer.terms,remaining);
  if(incompatible.length)return block("EXCLUSIVITY_CONFLICT",`Sponsor exclusivity/slot conflict; explicitly replace: ${incompatible.join(", ")}`);
  const facts=options.facts??{careerStarted:true,
    titles:Number((await tx.execute(sql`SELECT COUNT(*)::int AS n FROM career_event_results WHERE career_save_id=${root.id} AND participant_key=${HUMAN} AND is_champion`)).rows[0].n),
    professionalStatus:root.has_tour_card?"PROFESSIONAL" as const:"AMATEUR" as const,
    tourCard:root.has_tour_card??null,worldRanking:null,bestFinishByCircuit:{},qualifications:[]};
  const definition=sponsorCatalogue(offer.terms.sponsorDatabaseVersion).find(d=>d.key===offer.sponsor_key);
  if(!definition||evaluateRequirement(offer.kind==="RENEWAL"?offer.terms.renewalRequirement:definition.offerRequirement,facts)!==true)
    return block("REQUIREMENT_UNMET","Current sporting facts no longer meet this sponsor offer");
  if(offer.terms.geographicPreference&&offer.terms.geographicPreference!==root.settings_snapshot?.homeLocality)
    return block("LOCALITY_MISMATCH","This local sponsor requires the matching home locality");
  const activitySpec=offer.terms.contractFoundation?.activitySpecification;
  if(activitySpec){
    try{validateSponsorActivitySpecification(activitySpec,offer.tier,offer.terms.contractFoundation!.category);}
    catch(error){return block("INVALID_ACTIVITY_CLAUSES",error instanceof Error?error.message:"Invalid sponsor activity clauses");}
  }
  const end = contractEnd(offer.terms, scheduledStart.season, scheduledStart.week);
  const offerStart=timeIndex(scheduledStart.season,scheduledStart.week),offerEnd=timeIndex(end.season,end.week);
  const scheduledRows=(await tx.execute(sql`SELECT * FROM career_sponsor_contracts WHERE career_save_id=${root.id} AND status='SCHEDULED'`)).rows as (Omit<ContractRow,"terms">&{terms:unknown})[];
  for(const raw of scheduledRows){
    const scheduled={...raw,terms:parseSponsorTerms(raw.terms)} as ContractRow;
    if(timeIndex(scheduled.start_season,scheduled.start_week)<=offerEnd&&timeIndex(scheduled.end_season,scheduled.end_week)>=offerStart&&conflicts(offer.terms,[scheduled]).length)
      return block("FUTURE_TERM_CONFLICT","This offer conflicts with an already accepted future sponsor term");
  }
  if(remaining.length>=portfolioLimit(facts))return block("PORTFOLIO_FULL","Sponsor portfolio is full for current sporting stature; explicitly replace an owned contract");
  const contractId = stableUuid(root.world_seed, offer.terms.sponsorDatabaseVersion, "sponsor-contract", offer.id);
  const scheduled=offer.kind==="RENEWAL"&&timeIndex(scheduledStart.season,scheduledStart.week)>timeIndex(season,week);
  if(activitySpec&&!scheduled){
    const issue=await sponsorActivityScheduleIssue(tx,{saveId:root.id,contractId,season,week,endSeason:end.season,endWeek:end.week,specification:activitySpec},[...replacements]);
    if(issue)return block("ACTIVITY_SCHEDULE_UNAVAILABLE",issue);
  }
  return { ok: true as const, previous, replacements, scheduledStart, end, contractId, scheduled, activitySpec };
}

export async function acceptOffer(tx: CareerExecutor, root: RootRow, offerId: string, season: number, week: number,
  options:{replaceContractIds?:string[];facts?:SportingFacts}={}) {
  const rawOffer = (await tx.execute(sql`SELECT * FROM career_sponsor_offers WHERE career_save_id = ${root.id} AND id = ${offerId}`)).rows[0] as (Omit<OfferRow,"terms">&{terms:unknown}) | undefined;
  const offer:OfferRow|undefined=rawOffer?{...rawOffer,terms:parseSponsorTerms(rawOffer.terms)}:undefined;
  if (!offer) throw new CareerError(404, "Sponsor offer not found");
  if (offer.status === "ACCEPTED") {
    const existing = (await tx.execute(sql`SELECT * FROM career_sponsor_contracts WHERE career_save_id = ${root.id} AND offer_id = ${offerId}`)).rows[0] as ContractRow;
    return { contract: existing, created: false, expired: false as const };
  }
  if (offer.status !== "AVAILABLE") throw new CareerError(409, `Sponsor offer is ${offer.status.toLowerCase()}`);
  const assessment = await assessOfferAcceptance(tx, root, offer, season, week, options);
  if (!assessment.ok && assessment.block.code === "EXPIRED") {
    await tx.execute(sql`UPDATE career_sponsor_offers SET status = 'EXPIRED', status_reason = 'EXPIRED_BEFORE_ACCEPT', resolved_at = NOW() WHERE career_save_id = ${root.id} AND id = ${offerId}`);
    return { contract: null, created: false, expired: true as const };
  }
  if (!assessment.ok) throw new CareerError(409, assessment.block.message);
  const { previous, replacements, scheduledStart, end, contractId, scheduled, activitySpec } = assessment;
  // Close earned obligations for the current week before an explicit replacement ends them.
  await postDueGuaranteedPayments(tx, root, previous.filter(contract => replacements.has(contract.id)), season, week);
  if(replacements.size)await cancelInactiveSponsorActivities(tx,{saveId:root.id,season,week,contractIds:[...replacements]});
  for(const id of replacements){
    await tx.execute(sql`UPDATE career_sponsor_contracts SET status = 'TERMINATED', end_reason = 'EXPLICITLY_REPLACED', ended_at = NOW() WHERE career_save_id = ${root.id} AND id = ${id}`);
    await recordContractConclusion(tx,root,id,"TERMINATED","EXPLICITLY_REPLACED",season,week);
  }
  await tx.execute(sql`INSERT INTO career_sponsor_contracts (career_save_id, id, offer_id, sponsor_key, sponsor_database_version, tier, terms, start_season, start_week, end_season, end_week, status)
    VALUES (${root.id}, ${contractId}, ${offer.id}, ${offer.sponsor_key}, ${offer.terms.sponsorDatabaseVersion}, ${offer.tier}, ${JSON.stringify(offer.terms)}::jsonb, ${scheduledStart.season}, ${scheduledStart.week}, ${end.season}, ${end.week}, ${scheduled?"SCHEDULED":"ACTIVE"})`);
  if(activitySpec&&!scheduled){
    try{await materializeSponsorActivities(tx,{saveId:root.id,contractId,sponsorKey:offer.sponsor_key,worldSeed:root.world_seed,
      season,week,endSeason:end.season,endWeek:end.week,specification:activitySpec});}
    catch(error){throw new CareerError(409,error instanceof Error?error.message:"Sponsor activities cannot be scheduled in this contract window");}
  }
  await tx.execute(sql`UPDATE career_sponsor_offers SET status = 'ACCEPTED', resolved_at = NOW() WHERE career_save_id = ${root.id} AND id = ${offerId} AND status = 'AVAILABLE'`);
  // Other open offers stay open; a lower/equal-tier one can still be accepted to switch.
  // Signing money is paid when the term starts: now, or (a renewal signed before the old deal ends) on activation.
  if (!scheduled && offer.terms.signingBonusPence > 0) await postSigningMoney(tx, root, contractId, offer.kind, offer.terms, offer.sponsor_key, offerId, season, week);
  await syncSponsorCache(tx, root.id);
  return { contract: (await tx.execute(sql`SELECT * FROM career_sponsor_contracts WHERE career_save_id = ${root.id} AND id = ${contractId}`)).rows[0] as ContractRow, created: true, expired: false as const };
}

export async function declineOffer(tx: CareerExecutor, root: RootRow, offerId: string, reason = "PLAYER_DECLINED") {
  const offer = (await tx.execute(sql`SELECT status FROM career_sponsor_offers WHERE career_save_id = ${root.id} AND id = ${offerId}`)).rows[0];
  if (!offer) throw new CareerError(404, "Sponsor offer not found");
  if (offer.status === "DECLINED") return { declined: true, created: false };
  if (offer.status !== "AVAILABLE") throw new CareerError(409, `Sponsor offer is ${String(offer.status).toLowerCase()}`);
  await tx.execute(sql`UPDATE career_sponsor_offers SET status = 'DECLINED', status_reason = ${reason}, resolved_at = NOW() WHERE career_save_id = ${root.id} AND id = ${offerId}`);
  return { declined: true, created: true };
}

export async function withdrawOffer(tx: CareerExecutor, root: RootRow, offerId: string, reason: string) {
  const offer = (await tx.execute(sql`SELECT status FROM career_sponsor_offers WHERE career_save_id = ${root.id} AND id = ${offerId}`)).rows[0];
  if (!offer) throw new CareerError(404, "Sponsor offer not found");
  if (offer.status === "WITHDRAWN") return { withdrawn: true, created: false };
  if (offer.status !== "AVAILABLE") throw new CareerError(409, `Sponsor offer is ${String(offer.status).toLowerCase()}`);
  await tx.execute(sql`UPDATE career_sponsor_offers SET status = 'WITHDRAWN', status_reason = ${reason}, resolved_at = NOW()
    WHERE career_save_id = ${root.id} AND id = ${offerId} AND status = 'AVAILABLE'`);
  return { withdrawn: true, created: true };
}

/** Offer expiry, contract end (renewal / loss) and season-start review. Idempotent per (season, week). */
export async function advanceSponsorLifecycle(tx: CareerExecutor, root: RootRow, facts: () => Promise<SportingFacts>, season: number, week: number) {
  const now = timeIndex(season, week);
  await tx.execute(sql`UPDATE career_sponsor_offers SET status = 'EXPIRED', status_reason = 'LAPSED', resolved_at = NOW()
    WHERE career_save_id = ${root.id} AND status = 'AVAILABLE' AND ((expires_season - 1) * 52 + expires_week) < ${now}`);
  await syncExpiredSponsorJourneys(tx, root, season, week);
  const portfolio = await activeContracts(tx, root.id);
  let known: SportingFacts | null = null;
  const getFacts = async () => known ??= await facts();
  for (const active of portfolio) {
  const endIndex = timeIndex(active.end_season, active.end_week);
  const weeksToEnd = endIndex - now;
  // A renewal is presented during the final four Career weeks, not only after
  // the existing agreement has already ended. Its response window extends
  // through four weeks after expiry so the player can review and sign without
  // cutting the current term short.
  if (weeksToEnd >= 0 && weeksToEnd <= 4
      && evaluateRequirement(active.terms.renewalRequirement, await getFacts()) === true) {
    const operationKey = `renewal:${active.id}`;
    const expiry = fromIndex(endIndex + OFFER_LIFETIME_WEEKS);
    // Staying pays. A renewal raises the deal for the titles you won on it (10% a title, up to +50%) and for loyalty
    // (5% a term served with this sponsor, up to +25%), worked out from the sponsor's standard terms so raises never
    // compound, and pays a loyalty bonus in place of a signing fee: half the sponsor's signing fee after one term,
    // the full fee from two terms on. A rival's fresh offer has none of this.
    const titlesOnDeal = await titlesSince(tx, root.id, active.start_season, active.start_week);
    const termsServed = await termsServedWith(tx, root.id, active.sponsor_key);
    // Loyalty is earned by turning up: a required appearance missed on this deal costs the loyalty raise and bonus.
    const missedAppearances = Number((await tx.execute(sql`SELECT COUNT(*)::int AS n FROM career_sponsor_commitments
      WHERE career_save_id = ${root.id} AND contract_id = ${active.id} AND required AND status = 'MISSED'`)).rows[0]?.n ?? 0);
    const loyal = missedAppearances === 0;
    const raise = renewalRaise(titlesOnDeal) + (loyal ? loyaltyRaise(termsServed) : 0);
    const standard = sponsorCatalogue(active.terms.sponsorDatabaseVersion).find(d => d.key === active.sponsor_key)?.terms ?? null;
    const renewalTerms = raisedRenewalTerms(active.terms, raise, standard);
    renewalTerms.signingBonusPence = loyal ? loyaltyBonus(standard?.signingBonusPence ?? active.terms.signingBonusPence, termsServed) : 0;
    if (await insertOffer(tx, root, operationKey, "RENEWAL", renewalTerms,
      { trigger: operationKey, previousContractId: active.id, renewalWindowWeeks: 4, titlesOnDeal, termsServed, missedAppearances, raisePercent: Math.round(raise * 100),
        loyaltyBonusPence: renewalTerms.signingBonusPence,
        eligibilityEvidence:{requirement:active.terms.renewalRequirement,evaluatedAt:{season,week},eligible:true} }, season, week, expiry)) {
      const offerId = (await tx.execute(sql`SELECT id FROM career_sponsor_offers
        WHERE career_save_id = ${root.id} AND operation_key = ${operationKey}`)).rows[0]?.id;
      if (offerId) await createSponsorJourney(tx, root, {
        offerId: String(offerId), operationKey: `journey:${offerId}`, terms: renewalTerms,
        source: { kind: "RENEWAL", previousContractId: active.id, season, week },
      });
    }
  }
  if (timeIndex(active.end_season, active.end_week) < now) {
    const acceptedRenewal=(await tx.execute(sql`SELECT c.id FROM career_sponsor_contracts c
      JOIN career_sponsor_offers o ON o.career_save_id=c.career_save_id AND o.id=c.offer_id
      WHERE c.career_save_id=${root.id} AND c.status='SCHEDULED' AND o.source->>'previousContractId'=${active.id} LIMIT 1`)).rows[0];
    if(acceptedRenewal){
      await tx.execute(sql`UPDATE career_sponsor_contracts SET status='COMPLETED',end_reason='TERM_COMPLETED',ended_at=NOW()
        WHERE career_save_id=${root.id} AND id=${active.id}`);
      await recordContractConclusion(tx,root,active.id,"COMPLETED","TERM_COMPLETED",season,week);
      await cancelInactiveSponsorActivities(tx,{saveId:root.id,season,week,contractIds:[active.id]});
      continue;
    }
    const renew = evaluateRequirement(active.terms.renewalRequirement, await getFacts());
    if (renew === true) {
      await tx.execute(sql`UPDATE career_sponsor_contracts SET status = 'COMPLETED', end_reason = 'TERM_COMPLETED', ended_at = NOW() WHERE career_save_id = ${root.id} AND id = ${active.id}`);
      await recordContractConclusion(tx,root,active.id,"COMPLETED","TERM_COMPLETED",season,week);
      // Calendar catch-up or imported saves can reach the end without visiting
      // each of the four notice weeks. Preserve the decision loop in that case,
      // but never shorten the response window below the normal offer lifetime.
      const operationKey = `renewal:${active.id}`;
      const renewalTerms = structuredClone(active.terms);
      renewalTerms.signingBonusPence = 0;
      if (await insertOffer(tx, root, operationKey, "RENEWAL", renewalTerms,
        { trigger: operationKey, previousContractId: active.id, renewalWindowWeeks: 4, lateNotice: true,
          eligibilityEvidence:{requirement:active.terms.renewalRequirement,evaluatedAt:{season,week},eligible:true} }, season, week,
        fromIndex(endIndex + OFFER_LIFETIME_WEEKS))) {
        const offerId = (await tx.execute(sql`SELECT id FROM career_sponsor_offers
          WHERE career_save_id = ${root.id} AND operation_key = ${operationKey}`)).rows[0]?.id;
        if (offerId) await createSponsorJourney(tx, root, {
          offerId: String(offerId), operationKey: `journey:${offerId}`, terms: renewalTerms,
          source: { kind: "RENEWAL", previousContractId: active.id, season, week },
        });
      }
      await cancelInactiveSponsorActivities(tx,{saveId:root.id,season,week,contractIds:[active.id]});
    } else {
      await tx.execute(sql`UPDATE career_sponsor_contracts SET status = 'EXPIRED', end_reason = ${renew === false ? "RENEWAL_REQUIREMENT_NOT_MET" : "RENEWAL_AUTHORITY_UNKNOWN"}, ended_at = NOW()
        WHERE career_save_id = ${root.id} AND id = ${active.id}`);
      await recordContractConclusion(tx,root,active.id,"EXPIRED",renew === false ? "RENEWAL_REQUIREMENT_NOT_MET" : "RENEWAL_AUTHORITY_UNKNOWN",season,week);
      await cancelInactiveSponsorActivities(tx,{saveId:root.id,season,week,contractIds:[active.id]});
    }
  } else if (active && week === 1 && active.terms.retentionRequirement && evaluateRequirement(active.terms.retentionRequirement, await getFacts()) === false) {
    await tx.execute(sql`UPDATE career_sponsor_contracts SET status = 'TERMINATED', end_reason = 'RETENTION_REQUIREMENT_NOT_MET', ended_at = NOW() WHERE career_save_id = ${root.id} AND id = ${active.id}`);
    await recordContractConclusion(tx,root,active.id,"TERMINATED","RETENTION_REQUIREMENT_NOT_MET",season,week);
  }
  }
  const scheduled=(await tx.execute(sql`SELECT * FROM career_sponsor_contracts
    WHERE career_save_id=${root.id} AND status='SCHEDULED'
      AND ((start_season-1)*52+start_week)<=${now}
    ORDER BY start_season,start_week,id`)).rows as (Omit<ContractRow,"terms">&{terms:unknown})[];
  for(const raw of scheduled){
    const contract={...raw,terms:parseSponsorTerms(raw.terms)} as ContractRow;
    const previousId=String((await tx.execute(sql`SELECT source->>'previousContractId' AS id FROM career_sponsor_offers
      WHERE career_save_id=${root.id} AND id=${contract.offer_id}`)).rows[0]?.id??"");
    const previous=previousId?(await tx.execute(sql`SELECT status,end_season,end_week FROM career_sponsor_contracts
      WHERE career_save_id=${root.id} AND id=${previousId}`)).rows[0]:undefined;
    // These run as the calendar moves, so they wait rather than throw (a throw here stopped every week from then on):
    // a renewal starts once its original agreement has concluded and nothing active clashes with it.
    if(!previous||previous.status==="ACTIVE"||timeIndex(Number(previous.end_season),Number(previous.end_week))>=now)continue;
    if(conflicts(contract.terms,await activeContracts(tx,root.id)).length)continue;
    await tx.execute(sql`UPDATE career_sponsor_contracts SET status='ACTIVE'
      WHERE career_save_id=${root.id} AND id=${contract.id} AND status='SCHEDULED'`);
    // The renewal's loyalty bonus, now its term has begun (idempotent by contract).
    if (contract.terms.signingBonusPence > 0) await postSigningMoney(tx, root, contract.id, "RENEWAL", contract.terms, contract.sponsor_key, contract.offer_id, season, week);
    const spec=contract.terms.contractFoundation?.activitySpecification;
    // A renewal starting as the calendar moves: its duties are set up even if they don't all fit around what you've booked
    // since signing (you can free a week; a missed one costs the loyalty bonus). The week must never be stopped by it.
    if(spec)await materializeSponsorActivities(tx,{saveId:root.id,contractId:contract.id,sponsorKey:contract.sponsor_key,
      worldSeed:root.world_seed,season:contract.start_season,week:contract.start_week,endSeason:contract.end_season,endWeek:contract.end_week,specification:spec},{lenient:true});
    const journey=(await tx.execute(sql`SELECT id FROM career_sponsor_journeys
      WHERE career_save_id=${root.id} AND signed_contract_id=${contract.id} ORDER BY created_at DESC LIMIT 1`)).rows[0];
    if(journey)await appendSponsorJourneyEvent(tx,root,{journeyId:String(journey.id),eventKey:`contract-activated:${contract.id}`,
      eventType:"CONTRACT_ACTIVATED",offerId:contract.offer_id,season,week,
      details:{contractId:contract.id,headline:"Renewal term now active",summary:`The new ${contract.terms.displayName} term has begun.`}});
    await postDueGuaranteedPayments(tx,root,[contract],season,week);
  }
  await syncSponsorCache(tx, root.id);
}

// ------------------------------------------------------------------ hooks (A3 → A4)
/** Every save, old and new, prices trips by distance (travel v3); trips already paid for keep what they cost. */
export const TRAVEL_VERSION = 3;
export function createFinanceHooks(calendarProviders: () => CalendarProviders, factsProvider: () => SponsorFactsProvider): CalendarFinanceHooks {
  const home = (root: RootRow): Home => { const h = calendarProviders().sportingStatus.human(root);
    const careerEconomy=root.settings_snapshot?.careerEconomy as {purchases?:string[]}|undefined;
    const ownsTravelKit=careerEconomy?.purchases?.includes("travel-saver-kit")===true;
    return { locality: h.locality, country: h.country, zone: h.zone, travelVersion:TRAVEL_VERSION,travelDiscountPercent:ownsTravelKit?10:0 }; };
  const siblingsOf = async (tx: CareerExecutor, root: RootRow, event: InstanceRow) =>
    event.series_key ? (await tx.execute(sql`SELECT * FROM career_event_instances WHERE career_save_id = ${root.id} AND season = ${event.season} AND series_key = ${event.series_key}`)).rows as InstanceRow[] : [event];

  /** Entries made under older travel prices: re-estimate the money set aside for their trip at today's prices (once). */
  async function refreshReservations(tx: CareerExecutor, root: RootRow, h: Home) {
    const stale = (await tx.execute(sql`SELECT event_id, snapshot FROM career_event_finance WHERE career_save_id = ${root.id} AND status = 'ENTERED'
      AND snapshot->>'primaryEventId' = event_id::text AND COALESCE((snapshot->>'travelVersion')::int, 1) <> ${TRAVEL_VERSION}`)).rows;
    if (!stale.length) return;
    const contract = await loadCoveragePortfolio(tx, root.id, Number(root.current_season));
    for (const row of stale) {
      const snap = row.snapshot as { seriesEventIds?: string[]; travelChoice?: TravelChoice };
      const ids = snap.seriesEventIds?.length ? snap.seriesEventIds : [String(row.event_id)];
      const siblings = (await tx.execute(sql`SELECT * FROM career_event_instances WHERE career_save_id = ${root.id} AND id IN (${sql.join(ids.map(id => sql`${id}::uuid`), sql`, `)})`)).rows as InstanceRow[];
      if (!siblings.length) continue;
      const travelChoice = snap.travelChoice && ["AUTO", "GROUND_COMMUTE", "AIR_STAY"].includes(snap.travelChoice) ? snap.travelChoice : "AUTO";
      const e = estimateUnit(h, siblings, contract, new Map(), travelChoice);
      await tx.execute(sql`UPDATE career_event_finance SET estimated_trip_pence = ${e.estimatedTripPlayerPence},
        snapshot = snapshot || ${JSON.stringify({ travelVersion: TRAVEL_VERSION, travelChoice, band: e.band, nights: e.nights, estimate: { travelGrossPence: e.travelGrossPence, accommodationGrossPence: e.accommodationGrossPence } })}::jsonb,
        updated_at = NOW() WHERE career_save_id = ${root.id} AND event_id = ${row.event_id}`);
    }
  }

  async function preview(tx: CareerExecutor, root: RootRow, units: InstanceRow[][]) {
    const contract = await loadCoveragePortfolio(tx, root.id, Number(root.current_season));
    const usage:CoverageUsage = new Map();
    const balance = Number((await tx.execute(sql`SELECT balance_pence FROM career_saves WHERE id = ${root.id}`)).rows[0].balance_pence);
    const available = balance - await reservedPence(tx, root.id);
    return { available, balance, contract, estimates: units.map(u => estimateUnit(home(root), u, contract, usage)) };
  }

  /** Every event's immutable prize table in one insert; the human's money (rare) per event, in event order. */
  async function eventsCompleted(tx: CareerExecutor, root: RootRow, batch: readonly { event: InstanceRow; results: readonly { participant_key: string; finishing_position: number; is_champion: boolean }[] }[]) {
    if (!batch.length) return;
    await ensureFinanceState(tx, root.id);
    const eventVersions = new Map((await tx.execute(sql`SELECT event_id, MIN(finance_version)::int AS finance_version
      FROM career_event_finance WHERE career_save_id = ${root.id}
        AND status NOT IN ('WITHDRAWN', 'CANCELLED')
        AND event_id IN (${sql.join(batch.map(({ event }) => sql`${event.id}`), sql`, `)})
      GROUP BY event_id`)).rows.map(row => [String(row.event_id), Number(row.finance_version)]));
    const tables = batch.map(({ event }) => { const profile = profileFor(event, eventVersions.get(event.id) ?? FINANCE_VERSION);
      return { event_id: event.id, season: event.season, prize_profile_key: profile.prize.key, classification: event.classification, ranking_eligible: profile.rankingEligible, bands: profile.prize.bands,
        finance_version: eventVersions.get(event.id) ?? FINANCE_VERSION }; });
    await tx.execute(sql`INSERT INTO career_event_prize_tables (career_save_id, event_id, season, finance_version, prize_profile_key, classification, ranking_eligible, bands)
      SELECT ${root.id}::uuid, t.event_id, t.season, t.finance_version, t.prize_profile_key, t.classification, t.ranking_eligible, t.bands
      FROM jsonb_to_recordset(${packedRows(tables)}) AS t(event_id uuid, season integer, prize_profile_key text, classification text, ranking_eligible boolean, bands jsonb, finance_version integer)
      ON CONFLICT DO NOTHING`);
    for (const { event, results } of batch) {
      await humanEventMoney(tx, root, event, results);
      // Your own tournament: the organiser's share of the entry fees, once it's played.
      const hosted = (event.snapshot as { hosted?: HostedTerms }).hosted;
      const take = hosted ? organiserTake(hosted, results.length) : 0;
      if (hosted && take > 0) await post(tx, root, { operationKey: `hosting-income:${event.id}`, category: "HOSTING_INCOME", amountPence: take,
        reason: `Organiser's share of the entry fees — ${event.name} (${results.length} players)`, season: Number(root.current_season), week: Number(root.current_week), eventId: event.id,
        detail: { entrants: results.length, feePence: hosted.feePence, share: hosted.organiserShare } });
    }
  }

  /** The human's prize, prize award and sponsor event money for one completed event (no-op when they did not play). */
  async function humanEventMoney(tx: CareerExecutor, root: RootRow, event: InstanceRow, results: readonly { participant_key: string; finishing_position: number; is_champion: boolean }[]) {
    const profile = profileFor(event);
    const mine = results.find(r => r.participant_key === HUMAN);
    if (!mine) return;
    const season = Number(root.current_season), week = Number(root.current_week);
    const cash = prizeForPosition(profile.prize, mine.finishing_position);
    const ranking = profile.rankingEligible ? cash : 0;
    let ledgerId: string | null = null;
    if (cash > 0) ledgerId = (await post(tx, root, { operationKey: `prize:${event.id}`, category: "PRIZE", amountPence: cash, reason: `Prize money — ${event.name}`,
      season, week, eventId: event.id, detail: { finishingPosition: mine.finishing_position, prizeProfile: profile.prize.key, rankingEligiblePence: ranking } })).row.id;
    if (cash > 0) {
      // A manager takes a cut only of prize money from an event they got you into (an invitation you would not have had).
      const manager = await managerInviteFor(tx, root.id, event.id), cut = manager ? commissionOn(cash, manager) : 0;
      if (manager && cut > 0) await post(tx, root, { operationKey: `manager-commission:${event.id}`, category: "MANAGER_COMMISSION", amountPence: -cut,
        reason: `${manager.name} commission (${Math.round(manager.commission * 100)}%) — ${event.name}, the invitation they got you`, season, week, eventId: event.id,
        detail: { managerKey: manager.key, contractId: manager.contractId, source: "INVITATION", rate: manager.commission, prizePence: cash } });
    }
    await tx.execute(sql`INSERT INTO career_prize_awards (career_save_id, event_id, participant_key, season, finishing_position, cash_award_pence, ranking_eligible_pence, classification, ledger_entry_id)
      VALUES (${root.id}, ${event.id}, ${HUMAN}, ${event.season}, ${mine.finishing_position}, ${cash}, ${ranking}, ${event.classification}, ${ledgerId}) ON CONFLICT DO NOTHING`);
    await tx.execute(sql`UPDATE career_event_finance SET status = 'COMPLETED', estimated_trip_pence = 0, updated_at = NOW() WHERE career_save_id = ${root.id} AND event_id = ${event.id} AND status IN ('ENTERED','TRAVEL_COMMITTED')`);
    const played = (await tx.execute(sql`SELECT status FROM career_event_entries WHERE career_save_id = ${root.id} AND event_id = ${event.id} AND participant_key = ${HUMAN}`)).rows[0];
    const portfolio = await activeContracts(tx, root.id);
    if (played && played.status !== "WITHDRAWN") for (const contract of portfolio) {
      const pay = contract.terms.eventPayment;
      if (pay && pay.amountPence > 0 && pay.circuits.includes(event.circuit)) {
        const paid = Number((await tx.execute(sql`SELECT COUNT(*)::int AS n FROM career_finance_entries WHERE career_save_id = ${root.id} AND contract_id = ${contract.id}
          AND category = 'SPONSOR_EVENT_PAYMENT' AND season = ${season}`)).rows[0].n);
        if (paid < pay.maxEventsPerSeason) {
          const operationKey = `sponsor-event:${contract.id}:${event.id}`;
          const payment = await post(tx, root, { operationKey, category: "SPONSOR_EVENT_PAYMENT", amountPence: pay.amountPence,
            reason: `${contract.terms.displayName} event payment — ${event.name}`, season, week, eventId: event.id, contractId: contract.id });
          if (payment.created) await appendSponsorPaymentTimeline(tx, root, contract, {
            ledgerEntryId: payment.row.id,
            operationKey,
            headline: `${contract.terms.displayName} event payment posted`,
            amountPence: pay.amountPence,
            category: "SPONSOR_EVENT_PAYMENT",
            season,
            week,
            details: { eventId: event.id, eventName: event.name },
          });
        }
      }
      for (const bonus of contract.terms.performanceBonuses) {
        if (bonus.amountPence <= 0 || mine.finishing_position > bonus.maxPosition || !bonus.classifications.includes(event.classification) || (bonus.circuits && !bonus.circuits.includes(event.circuit))) continue;
        const operationKey = `sponsor-bonus:${contract.id}:${event.id}:${bonus.key}`;
        const paid = await post(tx, root, { operationKey, category: "SPONSOR_PERFORMANCE_BONUS", amountPence: bonus.amountPence,
          reason: `${contract.terms.displayName} ${bonus.key} bonus — ${event.name}`, season, week, eventId: event.id, contractId: contract.id, detail: { bonusKey: bonus.key, finishingPosition: mine.finishing_position } });
        if (paid.created) await appendSponsorPaymentTimeline(tx, root, contract, {
          ledgerEntryId: paid.row.id,
          operationKey,
          headline: `${contract.terms.displayName} performance bonus earned`,
          amountPence: bonus.amountPence,
          category: "SPONSOR_PERFORMANCE_BONUS",
          season,
          week,
          details: { bonusKey: bonus.key, eventId: event.id, eventName: event.name, finishingPosition: mine.finishing_position },
        });
      }
    }
    await evaluateOffers(tx, root, await factsProvider().facts(tx, root), `event:${event.id}`, season, week, {
      kind: "RESULT", eventId: event.id, eventName: event.name, circuit: event.circuit, classification: event.classification, season, week,
      finishingPosition: mine.finishing_position, isChampion: mine.is_champion,
    });
  }

  return {
    async entryCheck(tx, root, event, siblings, requestedChoice) {
      await ensureFinanceState(tx, root.id);
      const { available } = await preview(tx, root, [[...siblings]]);
      const choice = (requestedChoice as TravelChoice | undefined) ?? "AUTO";
      const choices = isWeeklyLeague(event) ? ["AUTO"] : eligibleTravelChoices(home(root), event);
      if (!choices.includes(choice)) throw new CareerError(400, "That travel option is not available for this event");
      const contract = await loadCoveragePortfolio(tx, root.id, Number(root.current_season));
      const estimate = estimateUnit(home(root), [...siblings], contract, new Map(), choice);
      return estimate.estimatedPlayerCostPence > available ? ["INSUFFICIENT_FUNDS" as DenialReason] : [];
    },

    async onHumanEntry(tx, root, event, siblings, requestedChoice) {
      await ensureFinanceState(tx, root.id);
      const { available } = await preview(tx, root, [[...siblings]]);
      const travelChoice = (requestedChoice as TravelChoice | undefined) ?? "AUTO";
      const choices = isWeeklyLeague(event) ? ["AUTO"] : eligibleTravelChoices(home(root), event);
      if (!choices.includes(travelChoice)) throw new CareerError(400, "That travel option is not available for this event");
      const contractForEstimate = await loadCoveragePortfolio(tx, root.id, Number(root.current_season));
      const e = estimateUnit(home(root), [...siblings], contractForEstimate, new Map(), travelChoice);
      if (e.estimatedPlayerCostPence > available) throw new InsufficientFundsError(e.estimatedPlayerCostPence, available);
      const season = Number(root.current_season), week = Number(root.current_week);
      const attempts = Number((await tx.execute(sql`SELECT COUNT(*)::int AS n FROM career_finance_entries WHERE career_save_id = ${root.id} AND event_id = ${e.primary.id} AND category = 'ENTRY_FEE'`)).rows[0].n);
      const existing = (await tx.execute(sql`SELECT status FROM career_event_finance WHERE career_save_id = ${root.id} AND event_id = ${e.primary.id}`)).rows[0];
      if (existing && existing.status !== "WITHDRAWN") return; // idempotent: already entered and charged
      const contract = await loadCoveragePortfolio(tx, root.id, season);
      const cover = portfolioCoverage(contract, new Map(), "ENTRY_FEE", e.primary.circuit, e.entryFeeGrossPence);
      if (e.entryFeeGrossPence > 0) {
        await post(tx, root, { operationKey: `entry:${e.primary.id}:a${attempts + 1}`, category: "ENTRY_FEE", amountPence: -(e.entryFeeGrossPence - cover.covered),
          reason: `Entry fee — ${e.primary.name}`, season, week, eventId: e.primary.id, grossAmountPence: e.entryFeeGrossPence, sponsorCoveredPence: cover.covered,
          contractId: cover.covered > 0 ? cover.contractId : null, detail: { feeProfile: e.profile.fee.key, basis: e.profile.fee.basis, ...(cover.rule !== null ? { coverageRule: cover.rule } : {}) } });
      }
      const snapshot = { profile: e.profile, travelVersion:home(root).travelVersion, travelChoice, band: e.band, nights: e.nights, estimate: { travelGrossPence: e.travelGrossPence, accommodationGrossPence: e.accommodationGrossPence },
        seriesEventIds: siblings.map(s => s.id) };
      for (const target of siblings) {
        const isPrimary = target.id === e.primary.id;
        const gross = isPrimary ? e.entryFeeGrossPence : 0, covered = isPrimary ? cover.covered : 0;
        await tx.execute(sql`INSERT INTO career_event_finance (career_save_id, event_id, season, finance_version, status, snapshot, entry_fee_gross_pence, entry_fee_covered_pence,
            entry_fee_paid_pence, estimated_trip_pence, entered_season, entered_week)
          VALUES (${root.id}, ${target.id}, ${target.season}, ${FINANCE_VERSION}, 'ENTERED', ${JSON.stringify({ ...snapshot, primaryEventId: e.primary.id })}::jsonb, ${gross}, ${covered},
            ${gross - covered}, ${isPrimary ? e.estimatedTripPlayerPence : 0}, ${season}, ${week})
          ON CONFLICT (career_save_id, event_id) DO UPDATE SET status = 'ENTERED', snapshot = EXCLUDED.snapshot, entry_fee_gross_pence = EXCLUDED.entry_fee_gross_pence,
            entry_fee_covered_pence = EXCLUDED.entry_fee_covered_pence, entry_fee_paid_pence = EXCLUDED.entry_fee_paid_pence, estimated_trip_pence = EXCLUDED.estimated_trip_pence,
            trip_id = NULL, entered_season = EXCLUDED.entered_season, entered_week = EXCLUDED.entered_week, updated_at = NOW()`);
      }
    },

    async onHumanWithdraw(tx, root, targets, postLock) {
      for (const target of targets) {
        const row = (await tx.execute(sql`SELECT * FROM career_event_finance WHERE career_save_id = ${root.id} AND event_id = ${target.id}`)).rows[0];
        if (!row || row.status === "WITHDRAWN" || row.status === "CANCELLED" || row.status === "COMPLETED") continue;
        const policy = (row.snapshot as { profile: EventFinanceProfile }).profile.refund;
        const percent = postLock ? policy.lateWithdrawEntryPercent : policy.withdrawBeforeCloseEntryPercent;
        await refundEntry(tx, root, target.id, percent, postLock ? "LATE_WITHDRAWAL" : "WITHDRAWAL_BEFORE_CLOSE");
        // Travel already committed is not refunded (policy); uncommitted travel was never charged.
        await tx.execute(sql`UPDATE career_event_finance SET status = 'WITHDRAWN', estimated_trip_pence = 0, updated_at = NOW() WHERE career_save_id = ${root.id} AND event_id = ${target.id}`);
      }
    },

    async beforeWeek(tx, root, season, week) {
      await ensureFinanceState(tx, root.id);
      await postDueGuaranteedPayments(tx, root, await activeContracts(tx, root.id), season, week);
      // Entered human events (still entered in A3) not yet travel-committed.
      const pending = (await tx.execute(sql`SELECT i.* FROM career_event_finance f JOIN career_event_instances i ON i.career_save_id = f.career_save_id AND i.id = f.event_id
        JOIN career_event_entries e ON e.career_save_id = f.career_save_id AND e.event_id = f.event_id AND e.participant_key = ${HUMAN} AND e.status <> 'WITHDRAWN'
        WHERE f.career_save_id = ${root.id} AND f.season = ${season} AND f.status = 'ENTERED' ORDER BY i.start_day, i.id`)).rows as InstanceRow[];
      if (!pending.length) return;
      const h = home(root);
      const pendingChoices = new Map((await tx.execute(sql`SELECT event_id, snapshot FROM career_event_finance WHERE career_save_id=${root.id} AND status='ENTERED'
        AND event_id IN (${sql.join(pending.map(e => sql`${e.id}::uuid`), sql`, `)})`)).rows.map(r => {
        const choice = (r.snapshot as { travelChoice?: TravelChoice }).travelChoice;
        return [String(r.event_id), choice && ["AUTO", "GROUND_COMMUTE", "AIR_STAY"].includes(choice) ? choice : "AUTO"] as const;
      }));
      await refreshReservations(tx, root, h);
      const firstDay = (week - 1) * 7 + 1, lastDay = week * 7;
      // Local events starting this week need no trip.
      for (const e of pending) if (e.start_day >= firstDay && e.start_day <= lastDay && travelBand(h, e) === "LOCAL") {
        await tx.execute(sql`UPDATE career_event_finance SET status = 'TRAVEL_COMMITTED', estimated_trip_pence = 0, updated_at = NOW() WHERE career_save_id = ${root.id} AND event_id = ${e.id}`);
      }
      // Weekly leagues travel night by night: each night this week is its own one-night trip, paid this week.
      for (const e of pending.filter(e => isWeeklyLeague(e) && travelBand(h, e) !== "LOCAL")) {
        const band = travelBand(h, e), j = journey(h, e), night = tripCost(band, 1, j.miles, j.sea);
        const contract = await loadCoveragePortfolio(tx, root.id, season);
        for (const day of leagueNightDays(e).filter(d => d >= firstDay && d <= lastDay)) {
          const tripKey = `s${season}:${e.id}:d${day}`, tripId = stableUuid(root.world_seed, FINANCE_VERSION, "trip", tripKey);
          const travelGrossPence=discountedTravelPence(night.travelPence,h);
          const travel = portfolioCoverage(contract, new Map(), "TRAVEL", e.circuit, travelGrossPence);
          const stay = portfolioCoverage(contract, new Map(), "ACCOMMODATION", e.circuit, night.accommodationPence);
          const balance = Number((await tx.execute(sql`SELECT balance_pence FROM career_saves WHERE id = ${root.id}`)).rows[0].balance_pence);
          // The whole league's travel was set aside at entry; never charge into debt if that money has since gone.
          const share = Math.min(1, Math.max(0, balance) / Math.max(1, travelGrossPence - travel.covered + night.accommodationPence - stay.covered));
          const destination = `${e.country}:${e.city}`;
          await tx.execute(sql`INSERT INTO career_trips (career_save_id, id, season, trip_key, band, destination, start_day, end_day, nights, event_ids, travel_gross_pence, travel_covered_pence,
              accommodation_gross_pence, accommodation_covered_pence, committed_season, committed_week)
            VALUES (${root.id}, ${tripId}, ${season}, ${tripKey}, ${band}, ${destination}, ${day}, ${day}, ${night.nights}, ${JSON.stringify([e.id])}::jsonb,
              ${travelGrossPence}, ${travel.covered}, ${night.accommodationPence}, ${stay.covered}, ${season}, ${week}) ON CONFLICT DO NOTHING`);
          const travelPaid = Math.floor((travelGrossPence - travel.covered) * share), stayPaid = Math.floor((night.accommodationPence - stay.covered) * share);
          if (travelGrossPence > 0) await post(tx, root, { operationKey: `travel:${tripKey}`, category: "TRAVEL", amountPence: -travelPaid,
            reason: `Travel (${band}) — ${e.name}, league night`, season, week, eventId: e.id, tripId, grossAmountPence: travelGrossPence, sponsorCoveredPence: travel.covered,
            contractId: travel.covered > 0 ? travel.contractId : null, detail: { band, events: [e.id], leagueNight: day, ...(travel.rule !== null ? { coverageRule: travel.rule } : {}) } });
          if (night.accommodationPence > 0) await post(tx, root, { operationKey: `accommodation:${tripKey}`, category: "ACCOMMODATION", amountPence: -stayPaid,
            reason: `Accommodation (1 night) — ${e.name}, league night`, season, week, eventId: e.id, tripId, grossAmountPence: night.accommodationPence, sponsorCoveredPence: stay.covered,
            contractId: stay.covered > 0 ? stay.contractId : null, detail: { band, nights: night.nights, leagueNight: day, ...(stay.rule !== null ? { coverageRule: stay.rule } : {}) } });
          const last = day === leagueNightDays(e).at(-1);
          await tx.execute(sql`UPDATE career_event_finance SET estimated_trip_pence = ${last ? 0 : sql`GREATEST(0, estimated_trip_pence - ${travelPaid + stayPaid})`},
            status = ${last ? "TRAVEL_COMMITTED" : "ENTERED"}, trip_id = ${tripId}, updated_at = NOW() WHERE career_save_id = ${root.id} AND event_id = ${e.id}`);
        }
      }
      for (const trip of groupTrips(h, pending.filter(e => !isWeeklyLeague(e)), pendingChoices)) {
        if (trip.start < firstDay || trip.start > lastDay) continue; // commits in the week its first event starts
        const first = trip.events[0];
        const tripKey = `s${season}:${first.id}`;
        const tripId = stableUuid(root.world_seed, FINANCE_VERSION, "trip", tripKey);
        const contract=await loadCoveragePortfolio(tx,root.id,season);
        const travelGrossPence=discountedTravelPence(trip.travelPence,h);
        const travel = portfolioCoverage(contract, new Map(), "TRAVEL", first.circuit, travelGrossPence);
        const stay = portfolioCoverage(contract, new Map(), "ACCOMMODATION", first.circuit, trip.accommodationPence);
        const playerCost = travelGrossPence - travel.covered + trip.accommodationPence - stay.covered;
        const balance = Number((await tx.execute(sql`SELECT balance_pence FROM career_saves WHERE id = ${root.id}`)).rows[0].balance_pence);
        if (playerCost > balance) {
          // Cannot travel (e.g. sponsor coverage lapsed): pre-lock withdrawal, no debt, no refund of a fee for a trip the player cannot make.
          for (const e of trip.events) {
            await tx.execute(sql`UPDATE career_event_entries SET status = 'WITHDRAWN', withdrawn_at = NOW() WHERE career_save_id = ${root.id} AND event_id = ${e.id} AND participant_key = ${HUMAN} AND status <> 'WITHDRAWN'`);
            await tx.execute(sql`DELETE FROM career_participant_bookings WHERE career_save_id = ${root.id} AND event_id = ${e.id} AND participant_key = ${HUMAN}`);
            await tx.execute(sql`UPDATE career_event_finance SET status = 'WITHDRAWN', estimated_trip_pence = 0, snapshot = snapshot || '{"withdrawnReason":"INSUFFICIENT_FUNDS_FOR_TRAVEL"}'::jsonb, updated_at = NOW()
              WHERE career_save_id = ${root.id} AND event_id = ${e.id}`);
          }
          continue;
        }
        await tx.execute(sql`INSERT INTO career_trips (career_save_id, id, season, trip_key, band, destination, start_day, end_day, nights, event_ids, travel_gross_pence, travel_covered_pence,
            accommodation_gross_pence, accommodation_covered_pence, committed_season, committed_week)
          VALUES (${root.id}, ${tripId}, ${season}, ${tripKey}, ${trip.band}, ${trip.destination}, ${trip.start}, ${trip.end}, ${trip.nights}, ${JSON.stringify(trip.events.map(e => e.id))}::jsonb,
            ${travelGrossPence}, ${travel.covered}, ${trip.accommodationPence}, ${stay.covered}, ${season}, ${week}) ON CONFLICT DO NOTHING`);
        if (travelGrossPence > 0) await post(tx, root, { operationKey: `travel:${tripKey}`, category: "TRAVEL", amountPence: -(travelGrossPence - travel.covered),
          reason: `Travel (${trip.band}) — ${trip.destination}`, season, week, eventId: first.id, tripId, grossAmountPence: travelGrossPence, sponsorCoveredPence: travel.covered,
          contractId: travel.covered > 0 ? travel.contractId : null, detail: { band: trip.band, events: trip.events.map(e => e.id), travelChoice: trip.choice, ...(travel.rule !== null ? { coverageRule: travel.rule } : {}) } });
        if (trip.accommodationPence > 0) await post(tx, root, { operationKey: `accommodation:${tripKey}`, category: "ACCOMMODATION", amountPence: -(trip.accommodationPence - stay.covered),
          reason: `Accommodation (${trip.nights} nights) — ${trip.destination}`, season, week, eventId: first.id, tripId, grossAmountPence: trip.accommodationPence, sponsorCoveredPence: stay.covered,
          contractId: stay.covered > 0 ? stay.contractId : null, detail: { band: trip.band, nights: trip.nights, travelChoice: trip.choice, ...(stay.rule !== null ? { coverageRule: stay.rule } : {}) } });
        for (const e of trip.events) await tx.execute(sql`UPDATE career_event_finance SET status = 'TRAVEL_COMMITTED', trip_id = ${tripId}, estimated_trip_pence = 0, updated_at = NOW()
          WHERE career_save_id = ${root.id} AND event_id = ${e.id}`);
      }
    },

    async onEventCancelled(tx, root, event, reason) {
      // Your own tournament called off: the prize money you put up comes back (the room was booked and paid for).
      const hosted = (event.snapshot as { hosted?: HostedTerms }).hosted;
      if (hosted && hosted.topUpPence > 0) await post(tx, root, { operationKey: `hosting-refund:${event.id}`, category: "HOSTING_INCOME", amountPence: hosted.topUpPence,
        reason: `Prize money returned — ${event.name} was called off`, season: Number(root.current_season), week: Number(root.current_week), eventId: event.id, detail: { reason } });
      const row = (await tx.execute(sql`SELECT * FROM career_event_finance WHERE career_save_id = ${root.id} AND event_id = ${event.id}`)).rows[0];
      if (!row || !["ENTERED", "TRAVEL_COMMITTED"].includes(String(row.status))) return;
      const policy = (row.snapshot as { profile: EventFinanceProfile }).profile.refund;
      await refundEntry(tx, root, event.id, policy.cancelledEntryPercent, `EVENT_CANCELLED:${reason}`);
      if (row.trip_id && (policy.cancelledTravelPercent > 0 || policy.cancelledAccommodationPercent > 0)) await refundTrip(tx, root, String(row.trip_id), event.id, policy);
      await tx.execute(sql`UPDATE career_event_finance SET status = 'CANCELLED', estimated_trip_pence = 0, updated_at = NOW() WHERE career_save_id = ${root.id} AND event_id = ${event.id}`);
    },

    async onEventCompleted(tx, root, event, results) {
      await eventsCompleted(tx, root, [{ event, results }]);
    },

    async onEventsCompleted(tx, root, batch) { await eventsCompleted(tx, root, batch); },

    async onCalendarMoved(tx, root, season, week) {
      await ensureFinanceState(tx, root.id);
      await postDueGuaranteedPayments(tx, root, await activeContracts(tx, root.id), season, week);
      await advanceSponsorLifecycle(tx, root, () => factsProvider().facts(tx, root), season, week);
      await tx.execute(sql`UPDATE career_sponsor_commitments SET status='AVAILABLE',updated_at=NOW()
        WHERE career_save_id=${root.id} AND status='PLANNED' AND scheduling_requirements->>'activitySpecVersion'='1'
          AND season=${season} AND available_from_week<=${week} AND due_week>=${week}`);
      // A booked appearance is done once its week has been played: you turned up (no separate "complete" tap needed).
      await tx.execute(sql`UPDATE career_sponsor_commitments SET status='COMPLETED',
          resolution_evidence=jsonb_build_object('season',season,'week',scheduled_week,'action','WEEK_PLAYED'),updated_at=NOW()
        WHERE career_save_id=${root.id} AND status='CONFIRMED' AND scheduled_week IS NOT NULL
          AND (season<${season} OR (season=${season} AND scheduled_week<${week}))`);
      await tx.execute(sql`UPDATE career_sponsor_opportunities SET status='COMPLETED',
          terms=terms||jsonb_build_object('completedSeason',season,'completedWeek',scheduled_week),updated_at=NOW()
        WHERE career_save_id=${root.id} AND status='CONFIRMED' AND scheduled_week IS NOT NULL
          AND (season<${season} OR (season=${season} AND scheduled_week<${week}))`);
      await tx.execute(sql`UPDATE career_sponsor_week_bookings SET status='COMPLETED'
        WHERE career_save_id=${root.id} AND status='CONFIRMED' AND (season<${season} OR (season=${season} AND week<${week}))`);
      await tx.execute(sql`UPDATE career_sponsor_commitments SET status='MISSED',updated_at=NOW()
        WHERE career_save_id=${root.id} AND required=true AND status IN ('PLANNED','AVAILABLE','CONFIRMED')
          AND scheduling_requirements->>'activitySpecVersion'='1'
          AND (season<${season} OR (season=${season} AND due_week<${week}))`);
      const missedRequired=(await tx.execute(sql`SELECT c.id,c.contract_id,c.season,c.due_week,c.commitment_type,s.terms
        FROM career_sponsor_commitments c JOIN career_sponsor_contracts s
          ON s.career_save_id=c.career_save_id AND s.id=c.contract_id
        WHERE c.career_save_id=${root.id} AND c.required=true AND c.status='MISSED'
          AND c.scheduling_requirements->>'activitySpecVersion'='1'`)).rows;
      for(const commitment of missedRequired){
        const signedTerms=parseSponsorTerms(commitment.terms);
        if(!signedTerms.contractFoundation?.terminationConditions.includes("MATERIAL_BREACH"))continue;
        const noticeId=stableUuid(root.world_seed,2,"SP-E2","missed-commitment-notice",String(commitment.id));
        await tx.execute(sql`INSERT INTO career_sponsor_compliance_notices
          (career_save_id,id,contract_id,activity_id,status,notice_type,details)
          VALUES(${root.id},${noticeId},${commitment.contract_id},${commitment.id},'OPEN','MISSED_REQUIRED_ACTIVITY',
            ${JSON.stringify({season:Number(commitment.season),dueWeek:Number(commitment.due_week),activityType:String(commitment.commitment_type),contractTerm:"MATERIAL_BREACH"})}::jsonb)
          ON CONFLICT(career_save_id,activity_id) DO NOTHING`);
      }
      await tx.execute(sql`UPDATE career_sponsor_opportunities SET status='EXPIRED',updated_at=NOW()
        WHERE career_save_id=${root.id} AND status IN ('AVAILABLE','ACCEPTED','CONFIRMED')
          AND terms->>'activitySpecVersion'='1'
          AND (season<${season} OR (season=${season} AND available_to_week<${week}))`);
      await cancelInactiveSponsorActivities(tx,{saveId:root.id,season,week});
    },

    async previews(tx, root, season, events) {
      await ensureFinanceState(tx, root.id);
      const out = new Map<string, { affordable: boolean } & Record<string, unknown>>();
      if (!events.length) return out;
      const seriesKeys = [...new Set(events.map(e => e.series_key).filter((k): k is string => !!k))];
      const series = seriesKeys.length ? (await tx.execute(sql`SELECT * FROM career_event_instances WHERE career_save_id = ${root.id} AND season = ${season}
        AND series_key IN (${sql.join(seriesKeys.map(k => sql`${k}`), sql`, `)})`)).rows as InstanceRow[] : [];
      const units = events.map(e => e.series_key ? series.filter(s => s.series_key === e.series_key) : [e]);
      const { available, balance, estimates } = await preview(tx, root, units);
      const contract = await loadCoveragePortfolio(tx, root.id, season);
      const committed = new Map((await tx.execute(sql`SELECT event_id, status, finance_version, entry_fee_paid_pence, entry_fee_covered_pence, trip_id, snapshot FROM career_event_finance WHERE career_save_id = ${root.id} AND season = ${season}`)).rows
        .map(r => [String(r.event_id), r]));
      events.forEach((event, i) => {
        const e = estimates[i];
        const c = committed.get(event.id);
        const prizeProfile = profileFor(event, Number(c?.finance_version ?? FINANCE_VERSION)).prize;
        const travelOptions = (isWeeklyLeague(event) ? ["AUTO" as const] : eligibleTravelChoices(home(root), event)).map(choice => {
          const option = choice === "AUTO" ? e : estimateUnit(home(root), units[i], contract, new Map(), choice);
          return { choice, label: TRAVEL_CHOICE_LABELS[choice], nights: option.nights,
            estimatedTravelPence: option.travelGrossPence, estimatedAccommodationPence: option.accommodationGrossPence,
            sponsorCoverage: { travelPence: option.travelCoveredPence, accommodationPence: option.accommodationCoveredPence },
            estimatedPlayerCostPence: option.estimatedPlayerCostPence };
        });
        const savedChoice = (c?.snapshot as { travelChoice?: TravelChoice } | undefined)?.travelChoice ?? "AUTO";
        out.set(event.id, {
          affordable: e.estimatedPlayerCostPence <= available, currency: "GBP", travelBand: e.band, nights: e.nights,
          entryFeePence: e.entryFeeGrossPence, entryFeeBasis: e.profile.fee.basis, estimatedTravelPence: e.travelGrossPence, estimatedAccommodationPence: e.accommodationGrossPence,
          travelOptions, travelChoice: savedChoice,
          sponsorCoverage: { entryFeePence: e.entryFeeCoveredPence, travelPence: e.travelCoveredPence, accommodationPence: e.accommodationCoveredPence },
          estimatedPlayerCostPence: e.estimatedPlayerCostPence, balancePence: balance, availablePence: available,
          prizeProfile: prizeProfile.key, topPrizePence: prizeProfile.bands[0]?.amountPence ?? 0, prizeBands: prizeProfile.bands, rankingEligible: e.profile.rankingEligible,
          prizePot: PRIZE_POTS[event.definition_key] ? { ...PRIZE_POTS[event.definition_key], entrants: event.field_locked_at ? Number(event.entrant_count) : null, typicalField: POT_TYPICAL_FIELD } : null,
          commitment: c ? { status: c.status, entryFeePaidPence: Number(c.entry_fee_paid_pence), entryFeeCoveredPence: Number(c.entry_fee_covered_pence), tripId: c.trip_id,
            travelChoice: savedChoice } : null,
        });
      });
      return out;
    },
    async conditionalEventPaymentPreviews(tx, root, season, events) {
      const out = new Map<string, { contractId: string; sponsorName: string; amountPence: number }[]>();
      if (!events.length) return out;
      const contracts = (await tx.execute(sql`SELECT id, sponsor_key, terms, status, start_season, start_week, end_season, end_week
        FROM career_sponsor_contracts WHERE career_save_id = ${root.id} AND status IN ('ACTIVE','SCHEDULED') ORDER BY id`)).rows;
      const paidCounts = new Map((await tx.execute(sql`SELECT contract_id, COUNT(*)::int AS paid_events FROM career_finance_entries
        WHERE career_save_id = ${root.id} AND season = ${season} AND category = 'SPONSOR_EVENT_PAYMENT' AND contract_id IS NOT NULL
        GROUP BY contract_id`)).rows.map(row => [String(row.contract_id), Number(row.paid_events)]));
      const used = new Map(paidCounts);
      for (const event of [...events].sort((a, b) => a.start_day - b.start_day || a.id.localeCompare(b.id))) {
        const matches: { contractId: string; sponsorName: string; amountPence: number }[] = [];
        for (const contract of contracts) {
          const terms = parseSponsorTerms(contract.terms);
          const payment = terms.eventPayment;
          const count = used.get(String(contract.id)) ?? 0;
          if (!payment || payment.amountPence <= 0 || count >= payment.maxEventsPerSeason || !payment.circuits.includes(event.circuit)) continue;
          const eventStart = timeIndex(season, event.start_week);
          const eventEnd = timeIndex(season, event.end_week);
          if (eventStart < timeIndex(Number(contract.start_season), Number(contract.start_week))
            || eventEnd > timeIndex(Number(contract.end_season), Number(contract.end_week))) continue;
          matches.push({ contractId: String(contract.id), sponsorName: terms.displayName, amountPence: payment.amountPence });
          used.set(String(contract.id), count + 1);
        }
        out.set(event.id, matches);
      }
      return out;
    },
  };
}

async function refundEntry(tx: CareerExecutor, root: RootRow, eventId: string, percent: number, reason: string) {
  // Only the current entry attempt (highest `entry:<event>:aN`) can be refunded; older attempts were settled when withdrawn.
  const charges = (await tx.execute(sql`SELECT * FROM career_finance_entries WHERE career_save_id = ${root.id} AND event_id = ${eventId} AND category = 'ENTRY_FEE'
    ORDER BY length(operation_key) DESC, operation_key DESC LIMIT 1`)).rows;
  for (const charge of charges) {
    const refunded = (await tx.execute(sql`SELECT 1 FROM career_finance_entries WHERE career_save_id = ${root.id} AND reverses_entry_id = ${charge.id}`)).rows.length;
    if (refunded) continue;
    const amount = Math.floor(-Number(charge.amount_pence) * percent / 100);
    if (amount <= 0) continue;
    await post(tx, root, { operationKey: `refund:entry:${charge.id}`, category: "REFUND", amountPence: amount, reason: `Entry refund (${percent}%) — ${reason}`,
      season: Number(root.current_season), week: Number(root.current_week), eventId, reversesEntryId: String(charge.id), detail: { percent, reason } });
  }
}
async function refundTrip(tx: CareerExecutor, root: RootRow, tripId: string, eventId: string, policy: RefundPolicy) {
  const trip = (await tx.execute(sql`SELECT * FROM career_trips WHERE career_save_id = ${root.id} AND id = ${tripId}`)).rows[0];
  const share = Math.max(1, (trip.event_ids as string[]).length);
  for (const [category, percent] of [["TRAVEL", policy.cancelledTravelPercent], ["ACCOMMODATION", policy.cancelledAccommodationPercent]] as const) {
    if (percent <= 0) continue;
    const charge = (await tx.execute(sql`SELECT * FROM career_finance_entries WHERE career_save_id = ${root.id} AND trip_id = ${tripId} AND category = ${category}`)).rows[0];
    if (!charge) continue;
    const amount = Math.floor(-Number(charge.amount_pence) / share * percent / 100);
    if (amount > 0) await post(tx, root, { operationKey: `refund:${category.toLowerCase()}:${tripId}:${eventId}`, category: "REFUND", amountPence: amount,
      reason: `${category} refund — event cancelled`, season: Number(root.current_season), week: Number(root.current_week), eventId, tripId, reversesEntryId: String(charge.id) });
  }
}

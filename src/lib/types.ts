import type { Formation } from "./formations";

export type { Formation } from "./formations";
export type Capture = "unrecorded" | "partial" | "complete";
export const positionCodes = {
  Goalkeeper: "GK",
  "Center back": "CB",
  "Left back": "LB",
  "Right back": "RB",
  "Defensive midfield": "DM",
  "Central midfield": "CM",
  "Attacking midfield": "AM",
  "Left midfield": "LM",
  "Right midfield": "RM",
  "Left wing": "LW",
  "Right wing": "RW",
  Striker: "ST",
  "Left striker": "LS",
  "Right striker": "RS",
} as const;
export type PreferredPosition = keyof typeof positionCodes;
export const preferredPositions = Object.keys(
  positionCodes,
) as PreferredPosition[];
export const positionGroups = [
  "Forward",
  "Midfielder",
  "Defender",
  "Goalkeeper",
] as const;
export type PositionGroup = (typeof positionGroups)[number];
export type CaptainPlayerDetails = {
  email: string;
  phone: string;
  relationshipNote: string;
  revision: number;
};
export type Player = {
  isPublic?: boolean;
  preferredPositions?: PreferredPosition[];
  // Returned only by captain-authorized projections; never stored in a public profile.
  captainDetails?: CaptainPlayerDetails;
  id: string;
  name: string;
  number: number;
  position: PositionGroup;
  secondaryPosition?: PositionGroup | null;
  initials: string;
  hometown: string;
  bio: string;
};
export type PlayerProfileInput = {
  isPublic: boolean;
  bio: string;
  hometown: string;
  preferredPositions: PreferredPosition[];
  email: string;
  phone: string;
  shareEmail: boolean;
  sharePhone: boolean;
  photo?: string | null;
};
export type MyPlayerProfile = PlayerProfileInput &
  Pick<Player, "id" | "name" | "initials" | "number" | "position" | "secondaryPosition"> & {
    photo: string | null;
    version: string;
  };
export type PlayerProfileExtras = { photo?: string; email?: string; phone?: string };
export type PlayerStat = {
  playerId: string;
  appeared: boolean;
  goals: number;
  assists: number | null;
};
export type PlayerLineupRole = {
  matchId: string;
  position: PreferredPosition;
  assignment: "starter" | "substitute";
};
export type DirectoryPlayer = Player & {
  rosterSeasonIds: string[];
  guestGames: number;
  appearances: number;
  /** Captains read every contact, but edit only players in their seasons. */
  canEdit?: boolean;
};
// Everything removing a player from one season would clear.
export type SeasonPlayerRecord = {
  appearances: number;
  goals: number;
  assists: number;
  hiddenGames: number;
  lineups: number;
  awards: number;
};
export type GuestChange = {
  matchId: string;
  revision: number;
  action: "add" | "remove";
  player: Player;
};
export type PlayerSeasonStats = Pick<
  Player,
  | "id"
  | "name"
  | "number"
  | "position"
  | "secondaryPosition"
  | "initials"
  | "isPublic"
> & {
  isGuest?: boolean;
  appearances: number;
  goals: number;
  assists: number;
  appearancesKnown: boolean;
  goalsKnown: boolean;
  assistsKnown: boolean;
};
export type SeasonStatsSnapshot = {
  teamView: boolean;
  privatePlayerCount: number;
  appearanceRecords?: number;
  goalRecords?: number;
  assistsTotal: number | null;
  assistsRecordedMatches: number;
  assistsCompleteMatches: number;
  players: PlayerSeasonStats[];
};
export type RsvpResponse = "in" | "maybe" | "out";
export type MatchRsvp = {
  matchId: string;
  playerId: string;
  response: RsvpResponse;
  updatedAt: string;
  needsConfirmation: boolean;
};
export type LineupOffset = { x: number; y: number };
export type LineupPayload = {
  formation: Formation;
  starters: (string | null)[];
  bench: string[];
  benchPositions?: Record<string, number>;
  slotPositions?: Partial<Record<number, PreferredPosition>>;
  pitchOffsets?: Partial<Record<number, LineupOffset>>;
  firstNamesOnly?: boolean;
  hideNumbers?: boolean;
};
export type MatchLineup = {
  matchId: string;
  payload: LineupPayload;
  shared: boolean;
  updatedAt: string;
  revision?: number;
  hasDraft?: boolean;
};
export type LineupPost = {
  id: string;
  matchId: string;
  kind: "official" | "suggestion";
  payload: LineupPayload;
  authorName: string;
  createdAt: string;
  canDelete: boolean;
};
export const clubColors = [
  "mauve", "navy", "blue", "teal", "green", "gold", "orange", "red", "black",
] as const;
export type ClubDetails = {
  name: string;
  slug: string;
  color: (typeof clubColors)[number];
};
export type Club = ClubDetails & { id: string; published: boolean };
export type SiteAdmin = {
  importsPaused: boolean;
  invites: { email: string; generation: string; expired: boolean }[];
};
/** One person's numbers. A false `Known` means nobody recorded that number. */
export type CareerNumbers = {
  appearances: number;
  goals: number;
  assists: number;
  appearancesKnown: boolean;
  goalsKnown: boolean;
  assistsKnown: boolean;
  /** Results of the matches this person played in. */
  wins: number;
  draws: number;
  losses: number;
};
/** Everything on My Career. Only the signed-in account can read its own. */
export type MyCareer = {
  clubs: (Pick<Club, "id" | "name" | "slug" | "color"> & {
    owner: boolean;
    /** Null until the account is linked to a player in this club. */
    playerId: string | null;
  })[];
  seasons: (CareerNumbers & {
    clubId: string;
    season: Season;
    rostered: boolean;
  })[];
  upcoming: {
    id: string;
    clubId: string;
    teamName: string;
    opponent: string;
    kickoff: string | null;
    timeZone: string;
    venue: string;
    /** Guests don't RSVP. */
    canRsvp: boolean;
    response: RsvpResponse | null;
    needsConfirmation: boolean;
  }[];
};
export type PlayerInvitation = {
  clubId: string;
  clubName: string;
  /** Missing until the database gives clubs addresses. */
  clubSlug?: string;
  playerName: string;
  invitedBy: string | null;
  generation: string;
};
export type PlayerAccount = {
  playerId: string;
  status: "active" | "invited" | "expired" | "unlinked";
  email: string | null;
  role: "captain" | "player" | null;
  owner?: boolean;
  ownerInvited?: boolean;
  captainSeasonIds?: string[];
  expiresAt: string | null;
};
export type Result = {
  decision?: "regulation" | "overtime" | "penalties";
  penaltyOutcome?: "W" | "L" | null;
  baseRevision?: number;
  home: number;
  away: number;
  onFieldHome: number;
  onFieldAway: number;
  basis: "played" | "forfeit" | "adjusted";
  reason: string;
  attendance: Capture;
  scorers: Capture;
  assists: Capture;
  ownGoals: number;
  stats: PlayerStat[];
  published: boolean;
  updatedAt?: string;
};
export type PlayoffRound =
  | "playoffs"
  | "quarterfinals"
  | "semifinals"
  | "finals";
export type Match = {
  playoffRound?: PlayoffRound | null;
  guestPlayerIds?: string[];
  source?: string;
  externalId?: string;
  fixtureOverride?: boolean;
  resultSource?: "leagueapps" | "captain";
  needsReview?: boolean;
  leagueScore?: {
    home: number;
    away: number;
    basis: "played" | "forfeit";
  } | null;
  revision?: number;
  id: string;
  seasonId: string;
  opponent: string;
  opponentCode: string;
  color: string;
  kickoff: string | null;
  venue: string;
  round: number;
  home: boolean;
  status: "scheduled" | "completed" | "postponed" | "cancelled";
  result?: Result;
};
export type RemovedFixture = Match & {
  source: string;
  removedAt: string;
  feedAvailable?: boolean | null;
};
export type LeagueStanding = {
  divisionName?: string;
  position: number;
  teamId: string;
  name: string;
  played: number;
  wins: number;
  losses: number;
  draws: number;
  goalsFor: number;
  goalsAgainst: number;
  difference: number;
  forfeits: number;
  points: number;
};
export type LeagueConnection = {
  kind?: "leagueapps" | "manual";
  leagueName?: string;
  scheduleUrl?: string;
  standingsUrl?: string;
  refreshesAutomatically?: boolean;
  unmatchedGames?: number;
  seasonId: string;
  teamId: string;
  teamName: string;
  standings: LeagueStanding[];
  lastSuccess: string | null;
  lastAttempt: string | null;
  error: string | null;
  state: "idle" | "queued" | "running" | "succeeded" | "failed";
};
export type Season = {
  year?: number | null;
  term?: "Winter" | "Spring" | "Summer" | "Fall" | null;
  teamName?: string;
  location?: string;
  leagueWebsite?: string;
  timeZone?: string;
  source?: "manual" | "leagueapps";
  manualStandings?: boolean;
  settingsRevision?: number;
  leagueTeams?: { id: string; name: string; isOurs: boolean }[];
  completed?: boolean;
  completedAt?: string | null;
  finalPosition?: number | null;
  revision?: number;
  id: string;
  name: string;
  competition: string;
  format: string;
};
export type SeasonSetupInput = {
  id: string;
  source: "manual" | "leagueapps";
  year: number;
  term: NonNullable<Season["term"]>;
  name: string;
  teamName: string;
  competition: string;
  location: string;
  leagueWebsite: string;
  timeZone: string;
  format: string;
  completed: boolean;
  manualStandings: boolean;
  teams: string[];
  rosterPlayerIds: string[];
  captainPlayerIds?: string[];
};
export type SeasonDetails = Pick<
  SeasonSetupInput,
  | "name"
  | "competition"
  | "teamName"
  | "location"
  | "leagueWebsite"
  | "timeZone"
  | "format"
  | "year"
  | "term"
>;
export type SeasonImportPreview = {
  divisionName?: string;
  phase: "ready";
  previewId: string;
  teamName: string;
  expiresAt: string;
  source: { origin: string; programId: string; teamId: string };
  games: {
    externalId: string;
    opponent: string;
    kickoff: string | null;
    venue: string;
    status: Match["status"];
    score: { home: number; away: number; basis: "played" | "forfeit" } | null;
  }[];
  standings: LeagueStanding[];
};
export type SeasonImportTeamChoice = {
  phase: "choose-team";
  teams: { teamId: string; name: string; divisionName?: string }[];
  origin: string;
  programId: string;
};
export type ManualLeagueResult = {
  id: string;
  seasonId: string;
  homeTeamId: string;
  awayTeamId: string;
  home: number;
  away: number;
  playedOn: string;
  decision: "regulation" | "overtime" | "penalties";
  penaltyOutcome: "W" | "L" | null;
  revision: number;
};
export type PrototypeData = {
  removedFixtures?: RemovedFixture[];
  seasons?: Season[];
  version: 1;
  players?: Player[];
  roster?: { seasonId: string; playerId: string }[];
  matches: Match[];
  drafts?: Record<string, Result>;
  history: { matchId: string; at: string; before?: Result; after: Result }[];
};

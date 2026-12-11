// Spectator live-event errors, kept free of database imports so they can be tested on their own.
export class LiveMatchVersionConflict extends Error {
  readonly currentVersion: number;

  constructor(currentVersion: number) {
    super("Live match state changed; reload the latest snapshot before retrying");
    this.name = "LiveMatchVersionConflict";
    this.currentVersion = currentVersion;
  }
}

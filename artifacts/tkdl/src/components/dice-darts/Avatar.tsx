export type DicePlayer = { id: number; name: string; avatarUpdatedAt?: string | null };
/** A player's picture, or their first letter. */
export const Avatar = ({ p }: { p: DicePlayer }) => <span className="av">{p.avatarUpdatedAt ? <img src={`/api/players/${p.id}/avatar-image?v=${encodeURIComponent(p.avatarUpdatedAt)}`} alt="" /> : p.name[0]?.toUpperCase()}</span>;

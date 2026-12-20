/** Version identities are immutable; change the ruleset only when semantics/operation order change. */
export const COMBAT_RULESET_VERSION = "eldoria-combat/1" as const;
export const BALANCE_PARAMETER_VERSION = "eldoria-balance/1" as const;
export const COMBAT_Q_SCALE = 1_000_000n;
export const COMBAT_Q_SCALE_NUMBER = 1_000_000;
export const COMBAT_NTH_ROOT_ALGORITHM = "bigint-floor-nth-root-bisect-v1" as const;

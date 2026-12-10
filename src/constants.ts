/**
 * Circuit parameters. They are compiled into the verification keys, so changing
 * any of them produces new keys and invalidates every proof made with the old ones.
 */

/**
 * Height of the account Merkle tree. A tree of height `h` holds `2^(h - 1)`
 * leaves, so the ledger has room for 524,288 accounts.
 */
export const LEDGER_HEIGHT = 20;

/**
 * Height of the per-epoch tree of state roots that a checkpoint commits to.
 * An epoch can therefore contain up to 512 states (the epoch's starting state
 * plus 511 transfers).
 */
export const CHECKPOINT_HEIGHT = 10;

/** Number of account slots in the ledger. */
export const LEDGER_CAPACITY = 2 ** (LEDGER_HEIGHT - 1);

/** Number of state roots a single checkpoint can commit to. */
export const CHECKPOINT_CAPACITY = 2 ** (CHECKPOINT_HEIGHT - 1);

/**
 * Poseidon prefixes used for domain separation. Every hashed object gets its
 * own prefix so that, for example, an account leaf can never be confused with
 * a transaction hash.
 */
export const HashPrefix = {
  account: 'ZkscAccount',
  transaction: 'ZkscTransaction',
  checkpoint: 'ZkscCheckpoint',
} as const;

/**
 * Tags prepended to every signed message so that a signature produced for one
 * purpose (a transfer) can never be replayed for another (an exit).
 */
export const SignatureDomain = {
  transfer: 'zksc/transfer',
  exit: 'zksc/exit',
} as const;

export type LedgerErrorCode =
  | 'EMPTY_KEY'
  | 'DUPLICATE_ACCOUNT'
  | 'LEDGER_FULL'
  | 'UNKNOWN_ACCOUNT'
  | 'SELF_TRANSFER'
  | 'ZERO_AMOUNT'
  | 'BAD_NONCE'
  | 'INSUFFICIENT_BALANCE'
  | 'BALANCE_OVERFLOW'
  | 'BAD_SIGNATURE'
  | 'EPOCH_FULL'
  | 'NOTHING_TO_WITHDRAW';

/**
 * Raised by the off-chain ledger when an operation would produce inputs the
 * circuits reject. Catching problems here gives a precise error in
 * milliseconds instead of a failed proof after many seconds.
 */
export class LedgerError extends Error {
  readonly code: LedgerErrorCode;

  constructor(code: LedgerErrorCode, message: string) {
    super(message);
    this.name = 'LedgerError';
    this.code = code;
  }
}

import { Field, Poseidon, PublicKey, Struct, UInt32, UInt64 } from 'o1js';
import { HashPrefix } from '../constants.js';

/**
 * A sidechain account. The ledger stores `account.hash()` as a Merkle leaf;
 * an unused slot holds `Field(0)`.
 */
export class Account extends Struct({
  publicKey: PublicKey,
  balance: UInt64,
  nonce: UInt32,
}) {
  /** A zero-balance account with nonce 0, as created by a first incoming transfer. */
  static fresh(publicKey: PublicKey): Account {
    return new Account({ publicKey, balance: UInt64.zero, nonce: UInt32.zero });
  }

  /** The Merkle leaf for this account. */
  hash(): Field {
    return Poseidon.hashWithPrefix(HashPrefix.account, Account.toFields(this));
  }

  /** Returns a copy with `amount` subtracted and the nonce incremented. */
  debit(amount: UInt64): Account {
    return new Account({
      publicKey: this.publicKey,
      balance: this.balance.sub(amount),
      nonce: this.nonce.add(1),
    });
  }

  /** Returns a copy with `amount` added. The nonce only moves on outgoing transfers. */
  credit(amount: UInt64): Account {
    return new Account({
      publicKey: this.publicKey,
      balance: this.balance.add(amount),
      nonce: this.nonce,
    });
  }
}

import { Field, Poseidon, PrivateKey, PublicKey, Signature, Struct, UInt32, UInt64 } from 'o1js';
import { HashPrefix, SignatureDomain } from '../constants.js';
import { domainTag } from './domain.js';

const TRANSFER_DOMAIN = domainTag(SignatureDomain.transfer);

/**
 * A transfer of `amount` from `from` to `to`. `nonce` must equal the sender's
 * current nonce, which stops a signed transaction from being replayed.
 */
export class Transaction extends Struct({
  from: PublicKey,
  to: PublicKey,
  amount: UInt64,
  nonce: UInt32,
}) {
  /**
   * The public commitment to this transaction (the `txHash` in a
   * {@link TransferStatement}).
   */
  hash(): Field {
    return Poseidon.hashWithPrefix(HashPrefix.transaction, Transaction.toFields(this));
  }

  /** The message the sender signs: a domain tag followed by the transaction fields. */
  signingMessage(): Field[] {
    return [TRANSFER_DOMAIN, ...Transaction.toFields(this)];
  }

  /** Signs the transaction with the sender's key. */
  sign(senderKey: PrivateKey): Signature {
    return Signature.create(senderKey, this.signingMessage());
  }
}

import { PrivateKey, PublicKey, Signature, UInt32, UInt64 } from 'o1js';
import { Sidechain, Transaction } from '../src/index.js';

export interface User {
  key: PrivateKey;
  publicKey: PublicKey;
}

export function user(): User {
  const key = PrivateKey.random();
  return { key, publicKey: key.toPublicKey() };
}

/** A signed transfer of `amount` from `from` to `to` with the given nonce. */
export function signedTransfer(
  from: User,
  to: PublicKey,
  amount: bigint | number,
  nonce: number,
): [Transaction, Signature] {
  const tx = new Transaction({
    from: from.publicKey,
    to,
    amount: UInt64.from(amount),
    nonce: UInt32.from(nonce),
  });
  return [tx, tx.sign(from.key)];
}

/** Alice (100) and Bob (40) at genesis; Carol has no account yet. */
export function genesis() {
  const alice = user();
  const bob = user();
  const carol = user();
  const chain = Sidechain.fromBalances([
    [alice.publicKey, 100n],
    [bob.publicKey, 40n],
  ]);
  return { alice, bob, carol, chain };
}

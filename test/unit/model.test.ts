import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Field, PublicKey, Signature, UInt32, UInt64 } from 'o1js';
import { Account, Checkpoint, ExitStatement, Transaction } from '../../src/index.js';
import { domainTag } from '../../src/model/domain.js';
import { user } from '../helpers.js';

describe('Account', () => {
  it('hashes deterministically and never to the empty leaf', () => {
    const { publicKey } = user();
    const a = new Account({ publicKey, balance: UInt64.from(5), nonce: UInt32.from(1) });
    const b = new Account({ publicKey, balance: UInt64.from(5), nonce: UInt32.from(1) });
    assert.ok(a.hash().equals(b.hash()).toBoolean());
    assert.ok(!a.hash().equals(Field(0)).toBoolean());
  });

  it('commits to every field', () => {
    const { publicKey } = user();
    const base = new Account({ publicKey, balance: UInt64.from(5), nonce: UInt32.from(1) });
    const variants = [
      new Account({ publicKey: user().publicKey, balance: base.balance, nonce: base.nonce }),
      new Account({ publicKey, balance: UInt64.from(6), nonce: base.nonce }),
      new Account({ publicKey, balance: base.balance, nonce: UInt32.from(2) }),
    ];
    for (const v of variants) assert.ok(!v.hash().equals(base.hash()).toBoolean());
  });

  it('debit moves balance and nonce; credit moves balance only', () => {
    const account = new Account({
      publicKey: user().publicKey,
      balance: UInt64.from(50),
      nonce: UInt32.from(3),
    });
    const debited = account.debit(UInt64.from(20));
    assert.equal(debited.balance.toBigInt(), 30n);
    assert.equal(debited.nonce.toBigint(), 4n);
    const credited = account.credit(UInt64.from(20));
    assert.equal(credited.balance.toBigInt(), 70n);
    assert.equal(credited.nonce.toBigint(), 3n);
  });

  it('fresh accounts are empty', () => {
    const fresh = Account.fresh(user().publicKey);
    assert.equal(fresh.balance.toBigInt(), 0n);
    assert.equal(fresh.nonce.toBigint(), 0n);
  });
});

describe('Transaction', () => {
  const alice = user();
  const bob = user();
  const tx = new Transaction({
    from: alice.publicKey,
    to: bob.publicKey,
    amount: UInt64.from(20),
    nonce: UInt32.from(0),
  });

  it('hash commits to amount and nonce', () => {
    const otherAmount = new Transaction({ ...tx, amount: UInt64.from(21) });
    const otherNonce = new Transaction({ ...tx, nonce: UInt32.from(1) });
    assert.ok(!tx.hash().equals(otherAmount.hash()).toBoolean());
    assert.ok(!tx.hash().equals(otherNonce.hash()).toBoolean());
  });

  it('signature verifies for the sender only', () => {
    const signature = tx.sign(alice.key);
    assert.ok(signature.verify(alice.publicKey, tx.signingMessage()).toBoolean());
    assert.ok(!signature.verify(bob.publicKey, tx.signingMessage()).toBoolean());
  });

  it('signature does not transfer to a modified transaction', () => {
    const signature = tx.sign(alice.key);
    const tampered = new Transaction({ ...tx, amount: UInt64.from(2000) });
    assert.ok(!signature.verify(alice.publicKey, tampered.signingMessage()).toBoolean());
  });
});

describe('domain separation', () => {
  it('encodes tags as distinct field elements', () => {
    assert.ok(!domainTag('zksc/transfer').equals(domainTag('zksc/exit')).toBoolean());
    assert.equal(domainTag('ab').toBigInt(), 0x6162n);
  });

  it('rejects empty and oversized tags', () => {
    assert.throws(() => domainTag(''), RangeError);
    assert.throws(() => domainTag('x'.repeat(32)), RangeError);
  });

  it('a signature without the exit tag is not a valid exit signature', () => {
    const owner = user();
    const exit = new ExitStatement({
      checkpointHash: Field(1),
      leafIndex: Field(0),
      owner: owner.publicKey,
      recipient: Field(2),
      amount: UInt64.from(3),
    });
    const fields = ExitStatement.toFields(exit);
    const rawSignature = Signature.create(owner.key, fields);
    assert.ok(!rawSignature.verify(owner.publicKey, exit.signingMessage()).toBoolean());
    assert.ok(exit.sign(owner.key).verify(owner.publicKey, exit.signingMessage()).toBoolean());
  });
});

describe('Checkpoint', () => {
  it('hash commits to epoch, states root and count', () => {
    const base = new Checkpoint({
      epoch: UInt32.from(0),
      statesRoot: Field(7),
      stateCount: UInt32.from(3),
    });
    const variants = [
      new Checkpoint({ ...base, epoch: UInt32.from(1) }),
      new Checkpoint({ ...base, statesRoot: Field(8) }),
      new Checkpoint({ ...base, stateCount: UInt32.from(2) }),
    ];
    for (const v of variants) assert.ok(!v.hash().equals(base.hash()).toBoolean());
  });
});

describe('PublicKey.empty', () => {
  it('is recognised as empty', () => {
    assert.ok(PublicKey.empty().isEmpty().toBoolean());
    assert.ok(!user().publicKey.isEmpty().toBoolean());
  });
});

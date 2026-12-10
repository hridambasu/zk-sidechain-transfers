import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Field, PublicKey, Signature, UInt32, UInt64 } from 'o1js';
import {
  Account,
  Ledger,
  LedgerError,
  Transaction,
  type LedgerErrorCode,
} from '../../src/index.js';
import { signedTransfer, user } from '../helpers.js';

function expectCode(code: LedgerErrorCode) {
  return (error: unknown) => error instanceof LedgerError && error.code === code;
}

function twoAccounts() {
  const alice = user();
  const bob = user();
  const ledger = new Ledger();
  ledger.open(alice.publicKey, 100n);
  ledger.open(bob.publicKey, 40n);
  return { alice, bob, ledger };
}

describe('Ledger.open', () => {
  it('assigns slots in order and updates the root', () => {
    const ledger = new Ledger();
    const empty = ledger.root;
    assert.equal(ledger.open(user().publicKey, 10n), 0);
    assert.equal(ledger.open(user().publicKey), 1);
    assert.equal(ledger.size, 2);
    assert.ok(!ledger.root.equals(empty).toBoolean());
  });

  it('rejects duplicate and empty keys', () => {
    const alice = user();
    const ledger = new Ledger();
    ledger.open(alice.publicKey);
    assert.throws(() => ledger.open(alice.publicKey), expectCode('DUPLICATE_ACCOUNT'));
    assert.throws(() => ledger.open(PublicKey.empty()), expectCode('EMPTY_KEY'));
  });

  it('root depends only on contents, not on construction path', () => {
    const { ledger } = twoAccounts();
    assert.ok(Ledger.fromSnapshot(ledger.snapshot()).root.equals(ledger.root).toBoolean());
    assert.ok(ledger.clone().root.equals(ledger.root).toBoolean());
  });

  it('witnesses open to the current root', () => {
    const { ledger } = twoAccounts();
    for (const index of [0, 1]) {
      const root = ledger.witness(index).calculateRoot(ledger.at(index).hash());
      assert.ok(root.equals(ledger.root).toBoolean());
    }
    assert.ok(ledger.witness(5).calculateRoot(Field(0)).equals(ledger.root).toBoolean());
  });
});

describe('Ledger.transfer', () => {
  it('moves funds, bumps the sender nonce and reports old/new roots', () => {
    const { alice, bob, ledger } = twoAccounts();
    const oldRoot = ledger.root;
    const inputs = ledger.transfer(...signedTransfer(alice, bob.publicKey, 30, 0));

    assert.equal(ledger.get(alice.publicKey)!.balance.toBigInt(), 70n);
    assert.equal(ledger.get(alice.publicKey)!.nonce.toBigint(), 1n);
    assert.equal(ledger.get(bob.publicKey)!.balance.toBigInt(), 70n);
    assert.equal(ledger.get(bob.publicKey)!.nonce.toBigint(), 0n);

    assert.ok(inputs.statement.oldRoot.equals(oldRoot).toBoolean());
    assert.ok(inputs.statement.newRoot.equals(ledger.root).toBoolean());
    assert.ok(inputs.statement.txHash.equals(inputs.tx.hash()).toBoolean());
    assert.equal(inputs.receiverIsNew.toBoolean(), false);
  });

  it('returns paths that chain old root -> intermediate root -> new root', () => {
    const { alice, bob, ledger } = twoAccounts();
    const inputs = ledger.transfer(...signedTransfer(alice, bob.publicKey, 30, 0));
    const { sender, senderPath, receiver, receiverPath, tx, statement } = inputs;

    assert.ok(senderPath.calculateRoot(sender.hash()).equals(statement.oldRoot).toBoolean());
    const intermediate = senderPath.calculateRoot(sender.debit(tx.amount).hash());
    assert.ok(receiverPath.calculateRoot(receiver.hash()).equals(intermediate).toBoolean());
    assert.ok(
      receiverPath
        .calculateRoot(receiver.credit(tx.amount).hash())
        .equals(statement.newRoot)
        .toBoolean(),
    );
  });

  it('opens an account for an unknown receiver in the next free slot', () => {
    const { alice, ledger } = twoAccounts();
    const carol = user();
    const inputs = ledger.transfer(...signedTransfer(alice, carol.publicKey, 25, 0));
    assert.equal(inputs.receiverIsNew.toBoolean(), true);
    assert.equal(ledger.indexOf(carol.publicKey), 2);
    assert.equal(ledger.get(carol.publicKey)!.balance.toBigInt(), 25n);
    assert.equal(inputs.receiverPath.calculateIndex().toBigInt(), 2n);
  });

  it('supports consecutive transfers with increasing nonces', () => {
    const { alice, bob, ledger } = twoAccounts();
    ledger.transfer(...signedTransfer(alice, bob.publicKey, 10, 0));
    ledger.transfer(...signedTransfer(alice, bob.publicKey, 10, 1));
    ledger.transfer(...signedTransfer(bob, alice.publicKey, 5, 0));
    assert.equal(ledger.get(alice.publicKey)!.balance.toBigInt(), 85n);
    assert.equal(ledger.get(bob.publicKey)!.balance.toBigInt(), 55n);
  });

  const rejections: Array<
    [string, LedgerErrorCode, (ctx: ReturnType<typeof twoAccounts>) => [Transaction, Signature]]
  > = [
    [
      'an unknown sender',
      'UNKNOWN_ACCOUNT',
      ({ bob }) => signedTransfer(user(), bob.publicKey, 1, 0),
    ],
    [
      'a self-transfer',
      'SELF_TRANSFER',
      ({ alice }) => signedTransfer(alice, alice.publicKey, 1, 0),
    ],
    [
      'a zero amount',
      'ZERO_AMOUNT',
      ({ alice, bob }) => signedTransfer(alice, bob.publicKey, 0, 0),
    ],
    ['a stale nonce', 'BAD_NONCE', ({ alice, bob }) => signedTransfer(alice, bob.publicKey, 1, 1)],
    [
      'an overdraft',
      'INSUFFICIENT_BALANCE',
      ({ alice, bob }) => signedTransfer(alice, bob.publicKey, 101, 0),
    ],
    [
      'the empty receiver key',
      'EMPTY_KEY',
      ({ alice }) => signedTransfer(alice, PublicKey.empty(), 1, 0),
    ],
    [
      'a signature by someone else',
      'BAD_SIGNATURE',
      ({ alice, bob }) => {
        const [tx] = signedTransfer(alice, bob.publicKey, 1, 0);
        return [tx, tx.sign(bob.key)];
      },
    ],
    [
      'a signature over a different amount',
      'BAD_SIGNATURE',
      ({ alice, bob }) => {
        const [, signature] = signedTransfer(alice, bob.publicKey, 1, 0);
        const [tx] = signedTransfer(alice, bob.publicKey, 99, 0);
        return [tx, signature];
      },
    ],
  ];

  for (const [name, code, build] of rejections) {
    it(`rejects ${name} and leaves the ledger untouched`, () => {
      const ctx = twoAccounts();
      const before = ctx.ledger.root;
      assert.throws(() => ctx.ledger.transfer(...build(ctx)), expectCode(code));
      assert.ok(ctx.ledger.root.equals(before).toBoolean());
      assert.equal(ctx.ledger.size, 2);
    });
  }

  it('rejects a credit that would overflow UInt64', () => {
    const alice = user();
    const bob = user();
    const ledger = new Ledger();
    ledger.open(alice.publicKey, 10n);
    ledger.open(bob.publicKey, UInt64.MAXINT());
    assert.throws(
      () => ledger.transfer(...signedTransfer(alice, bob.publicKey, 1, 0)),
      expectCode('BALANCE_OVERFLOW'),
    );
  });
});

describe('Ledger.fromSnapshot', () => {
  it('rejects snapshots with duplicate owners', () => {
    const { publicKey } = user();
    const account = new Account({ publicKey, balance: UInt64.from(1), nonce: UInt32.zero });
    assert.throws(() => Ledger.fromSnapshot([account, account]), expectCode('DUPLICATE_ACCOUNT'));
  });
});

/**
 * Runs the transfer circuit with full constraint checking (no proof) on honest
 * inputs and on inputs a dishonest prover might try.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Bool, Field, PublicKey, UInt64 } from 'o1js';
import {
  Account,
  checkTransfer,
  Ledger,
  TransferStatement,
  type TransferInputs,
} from '../../src/index.js';
import { signedTransfer, user } from '../helpers.js';

function setup() {
  const alice = user();
  const bob = user();
  const carol = user();
  const ledger = new Ledger();
  ledger.open(alice.publicKey, 100n);
  ledger.open(bob.publicKey, 40n);
  return { alice, bob, carol, ledger };
}

/** Honest inputs for Alice -> Bob (20), with fields optionally overridden. */
function aliceToBob(patch: Partial<TransferInputs> = {}) {
  const ctx = setup();
  const honest = ctx.ledger.transfer(...signedTransfer(ctx.alice, ctx.bob.publicKey, 20, 0));
  return { ...ctx, honest, inputs: { ...honest, ...patch } };
}

/** Replaces the transaction and re-commits `txHash` to it, so the hash check passes. */
function withTransaction(
  inputs: TransferInputs,
  [tx, signature]: ReturnType<typeof signedTransfer>,
): TransferInputs {
  return {
    ...inputs,
    tx,
    signature,
    statement: new TransferStatement({ ...inputs.statement, txHash: tx.hash() }),
  };
}

describe('transfer circuit: honest provers', () => {
  it('accepts a transfer between existing accounts in sibling slots', async () => {
    await checkTransfer(aliceToBob().inputs);
  });

  it('accepts a transfer that opens the receiver account', async () => {
    const { alice, carol, ledger } = setup();
    await checkTransfer(ledger.transfer(...signedTransfer(alice, carol.publicKey, 30, 0)));
  });

  it('accepts a chain of transfers, each against the previous root', async () => {
    const { alice, bob, carol, ledger } = setup();
    const steps = [
      ledger.transfer(...signedTransfer(alice, bob.publicKey, 10, 0)),
      ledger.transfer(...signedTransfer(bob, carol.publicKey, 25, 0)),
      ledger.transfer(...signedTransfer(carol, alice.publicKey, 5, 0)),
      ledger.transfer(...signedTransfer(alice, carol.publicKey, 95, 1)),
    ];
    for (let i = 1; i < steps.length; i++) {
      assert.ok(steps[i]!.statement.oldRoot.equals(steps[i - 1]!.statement.newRoot).toBoolean());
    }
    for (const step of steps) await checkTransfer(step);
  });

  it('accepts a transfer of the entire balance', async () => {
    const { alice, bob, ledger } = setup();
    await checkTransfer(ledger.transfer(...signedTransfer(alice, bob.publicKey, 100, 0)));
  });
});

describe('transfer circuit: rejects', () => {
  it('a newRoot that does not follow from the transfer', async () => {
    const { honest } = aliceToBob();
    const inputs = {
      ...honest,
      statement: new TransferStatement({ ...honest.statement, newRoot: Field(1) }),
    };
    await assert.rejects(checkTransfer(inputs), /newRoot does not match/);
  });

  it('a txHash for a different transaction', async () => {
    const { honest } = aliceToBob();
    const inputs = {
      ...honest,
      statement: new TransferStatement({ ...honest.statement, txHash: Field(7) }),
    };
    await assert.rejects(checkTransfer(inputs), /txHash does not commit/);
  });

  it('a signature from anyone but the sender', async () => {
    const { honest, bob } = aliceToBob();
    await assert.rejects(
      checkTransfer({ ...honest, signature: honest.tx.sign(bob.key) }),
      /invalid sender signature/,
    );
  });

  it('a sender balance that is not in the old state', async () => {
    const { honest } = aliceToBob();
    const sender = new Account({ ...honest.sender, balance: UInt64.from(1_000_000) });
    await assert.rejects(
      checkTransfer({ ...honest, sender }),
      /sender account is not in the old state/,
    );
  });

  it('spending more than the sender holds', async () => {
    const { honest, alice, bob } = aliceToBob();
    const inputs = withTransaction(honest, signedTransfer(alice, bob.publicKey, 150, 0));
    await assert.rejects(checkTransfer(inputs), /insufficient balance/);
  });

  it('replaying an already-used nonce', async () => {
    const { alice, bob, ledger } = setup();
    const replayed = signedTransfer(alice, bob.publicKey, 20, 0);
    ledger.transfer(...replayed);
    const next = ledger.transfer(...signedTransfer(alice, bob.publicKey, 1, 1));
    await assert.rejects(checkTransfer(withTransaction(next, replayed)), /nonce does not match/);
  });

  it('pretending an existing receiver is a new account', async () => {
    const { honest, bob } = aliceToBob();
    const inputs = { ...honest, receiver: Account.fresh(bob.publicKey), receiverIsNew: Bool(true) };
    await assert.rejects(checkTransfer(inputs), /receiver slot is not in the intermediate state/);
  });

  it('opening a new account with a non-zero balance', async () => {
    const { alice, carol, ledger } = setup();
    const honest = ledger.transfer(...signedTransfer(alice, carol.publicKey, 30, 0));
    const receiver = new Account({ ...honest.receiver, balance: UInt64.from(500) });
    await assert.rejects(checkTransfer({ ...honest, receiver }), /must start empty/);
  });

  it('crediting a different account than tx.to', async () => {
    const { alice, bob, carol, ledger } = setup();
    // Alice signs a payment to Carol, but the prover credits Bob's existing account.
    const toBob = ledger.clone().transfer(...signedTransfer(alice, bob.publicKey, 20, 0));
    const inputs = withTransaction(toBob, signedTransfer(alice, carol.publicKey, 20, 0));
    await assert.rejects(checkTransfer(inputs));
  });

  it('the empty public key as receiver', async () => {
    const { honest, alice } = aliceToBob();
    const inputs = withTransaction(honest, signedTransfer(alice, PublicKey.empty(), 20, 0));
    await assert.rejects(checkTransfer(inputs), /receiver is the empty public key/);
  });

  it('a self-transfer', async () => {
    const { honest, alice } = aliceToBob();
    const inputs = withTransaction(honest, signedTransfer(alice, alice.publicKey, 20, 0));
    await assert.rejects(checkTransfer(inputs), /sender and receiver must differ/);
  });

  it('a zero amount', async () => {
    const { honest, alice, bob } = aliceToBob();
    const inputs = withTransaction(honest, signedTransfer(alice, bob.publicKey, 0, 0));
    await assert.rejects(checkTransfer(inputs), /amount must be positive/);
  });
});

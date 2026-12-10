/**
 * Runs the exit circuit with full constraint checking (no proof) on honest
 * inputs and on inputs a dishonest prover might try.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Field, MerkleTree, UInt64 } from 'o1js';
import {
  Account,
  CertifiedCheckpoint,
  CHECKPOINT_HEIGHT,
  CheckpointWitness,
  checkExit,
  ExitStatement,
  Ledger,
  type ExitInputs,
} from '../../src/index.js';
import { genesis, signedTransfer, user, type User } from '../helpers.js';

const RECIPIENT = Field(0xbeefn);

/** Bob's honest exit after receiving 15 from Alice (balance 55). */
function bobExit() {
  const { alice, bob, chain } = genesis();
  chain.transfer(...signedTransfer(alice, bob.publicKey, 15, 0));
  const certified = chain.certify();
  const statement = certified.exitStatement(bob.publicKey, RECIPIENT);
  const inputs = certified.prepareExit(statement, statement.sign(bob.key));
  return { alice, bob, certified, inputs };
}

/** Replaces the statement and re-signs it as `signer`. */
function resign(inputs: ExitInputs, statement: ExitStatement, signer: User): ExitInputs {
  return { ...inputs, statement, signature: statement.sign(signer.key) };
}

describe('exit circuit: honest provers', () => {
  it('accepts an exit of the full balance in the last state', async () => {
    await checkExit(bobExit().inputs);
  });

  it('accepts an exit from a checkpoint with a single state', async () => {
    const { alice, chain } = genesis();
    const certified = chain.certify();
    const statement = certified.exitStatement(alice.publicKey, RECIPIENT);
    await checkExit(certified.prepareExit(statement, statement.sign(alice.key)));
  });

  it('accepts an exit by an account opened during the epoch', async () => {
    const { alice, carol, chain } = genesis();
    chain.transfer(...signedTransfer(alice, carol.publicKey, 33, 0));
    const certified = chain.certify();
    const statement = certified.exitStatement(carol.publicKey, RECIPIENT);
    assert.equal(statement.amount.toBigInt(), 33n);
    await checkExit(certified.prepareExit(statement, statement.sign(carol.key)));
  });
});

describe('exit circuit: rejects', () => {
  it('an exit against an earlier state in which the owner held more', async () => {
    // Bob is paid 30 (state 1: 70), then spends 60 (state 2: 10), then tries
    // to exit with the 70 he held in state 1.
    const alice = user();
    const bob = user();
    const ledger = new Ledger();
    ledger.open(alice.publicKey, 100n);
    ledger.open(bob.publicKey, 40n);
    const roots = [ledger.root];
    ledger.transfer(...signedTransfer(alice, bob.publicKey, 30, 0));
    roots.push(ledger.root);
    const richState = ledger.clone();
    ledger.transfer(...signedTransfer(bob, alice.publicKey, 60, 0));
    roots.push(ledger.root);

    const certified = new CertifiedCheckpoint(0, roots, ledger.snapshot());
    const statesTree = new MerkleTree(CHECKPOINT_HEIGHT);
    statesTree.fill(roots);
    const richAccount = richState.get(bob.publicKey)!;
    assert.equal(richAccount.balance.toBigInt(), 70n);

    const statement = new ExitStatement({
      checkpointHash: certified.hash,
      leafIndex: Field(1),
      owner: bob.publicKey,
      recipient: RECIPIENT,
      amount: richAccount.balance,
    });
    const inputs: ExitInputs = {
      statement,
      checkpoint: certified.checkpoint,
      statePath: new CheckpointWitness(statesTree.getWitness(1n)),
      stateRoot: roots[1]!,
      account: richAccount,
      accountPath: richState.witness(1),
      signature: statement.sign(bob.key),
    };
    await assert.rejects(checkExit(inputs), /not the last state/);
  });

  it('claiming more than the balance', async () => {
    const { inputs, bob } = bobExit();
    const statement = new ExitStatement({ ...inputs.statement, amount: UInt64.from(56) });
    await assert.rejects(
      checkExit(resign(inputs, statement, bob)),
      /amount must equal the account balance/,
    );
  });

  it('claiming less than the balance (exits are all-or-nothing)', async () => {
    const { inputs, bob } = bobExit();
    const statement = new ExitStatement({ ...inputs.statement, amount: UInt64.from(1) });
    await assert.rejects(
      checkExit(resign(inputs, statement, bob)),
      /amount must equal the account balance/,
    );
  });

  it('redirecting the payout after the owner signed', async () => {
    const { inputs } = bobExit();
    const statement = new ExitStatement({ ...inputs.statement, recipient: Field(0xbad) });
    await assert.rejects(checkExit({ ...inputs, statement }), /invalid owner signature/);
  });

  it('a signature by anyone but the owner', async () => {
    const { inputs, alice } = bobExit();
    await assert.rejects(
      checkExit(resign(inputs, inputs.statement, alice)),
      /invalid owner signature/,
    );
  });

  it('a leafIndex that does not match the account path', async () => {
    const { inputs, bob } = bobExit();
    const statement = new ExitStatement({ ...inputs.statement, leafIndex: Field(0) });
    await assert.rejects(checkExit(resign(inputs, statement, bob)), /does not lead to leafIndex/);
  });

  it('a checkpoint other than the one in the statement', async () => {
    const { inputs, bob } = bobExit();
    const statement = new ExitStatement({ ...inputs.statement, checkpointHash: Field(123) });
    await assert.rejects(checkExit(resign(inputs, statement, bob)), /checkpoint does not match/);
  });

  it('an account that is not in the last state', async () => {
    const { inputs, bob } = bobExit();
    const forged = new Account({ ...inputs.account, balance: UInt64.from(1_000) });
    const statement = new ExitStatement({ ...inputs.statement, amount: forged.balance });
    const attempt = { ...resign(inputs, statement, bob), account: forged };
    await assert.rejects(checkExit(attempt), /account is not in the last state/);
  });

  it("claiming someone else's account", async () => {
    const { inputs, alice } = bobExit();
    // Alice names herself as owner of Bob's slot and signs with her own key.
    const statement = new ExitStatement({ ...inputs.statement, owner: alice.publicKey });
    await assert.rejects(checkExit(resign(inputs, statement, alice)));
  });

  it('a state root that is not in the checkpoint', async () => {
    const { inputs, bob } = bobExit();
    const ledger = Ledger.fromSnapshot([inputs.account]);
    const attempt = {
      ...resign(inputs, inputs.statement, bob),
      stateRoot: ledger.root,
      accountPath: ledger.witness(0),
    };
    await assert.rejects(checkExit(attempt), /state root is not in the checkpoint/);
  });
});

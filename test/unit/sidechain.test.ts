import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Field, MerkleTree } from 'o1js';
import {
  CertifiedCheckpoint,
  CHECKPOINT_CAPACITY,
  CHECKPOINT_HEIGHT,
  LedgerError,
  type LedgerErrorCode,
} from '../../src/index.js';
import { genesis, signedTransfer, user } from '../helpers.js';

function expectCode(code: LedgerErrorCode) {
  return (error: unknown) => error instanceof LedgerError && error.code === code;
}

describe('Sidechain epochs', () => {
  it('records the genesis root and one state per transfer', () => {
    const { alice, bob, chain } = genesis();
    const genesisRoot = chain.root;
    assert.equal(chain.pendingStates.length, 1);

    chain.transfer(...signedTransfer(alice, bob.publicKey, 10, 0));
    chain.transfer(...signedTransfer(bob, alice.publicKey, 5, 0));
    assert.equal(chain.pendingStates.length, 3);
    assert.ok(chain.pendingStates[0]!.equals(genesisRoot).toBoolean());
    assert.ok(chain.pendingStates[2]!.equals(chain.root).toBoolean());
  });

  it('certify closes the epoch and seeds the next with the current root', () => {
    const { alice, bob, chain } = genesis();
    chain.transfer(...signedTransfer(alice, bob.publicKey, 10, 0));
    const first = chain.certify();

    assert.equal(chain.epoch, 1);
    assert.equal(first.checkpoint.epoch.toBigint(), 0n);
    assert.equal(first.checkpoint.stateCount.toBigint(), 2n);
    assert.ok(first.lastStateRoot.equals(chain.root).toBoolean());
    assert.deepEqual(
      chain.pendingStates.map((r) => r.toString()),
      [chain.root.toString()],
    );

    const second = chain.certify();
    assert.equal(second.checkpoint.epoch.toBigint(), 1n);
    assert.ok(!second.hash.equals(first.hash).toBoolean());
    assert.equal(chain.checkpoints.length, 2);
  });

  it('checkpoint statesRoot is the Merkle root of the epoch state roots', () => {
    const { alice, bob, chain } = genesis();
    chain.transfer(...signedTransfer(alice, bob.publicKey, 10, 0));
    const roots = [...chain.pendingStates];
    const certified = chain.certify();
    const tree = new MerkleTree(CHECKPOINT_HEIGHT);
    tree.fill(roots);
    assert.ok(certified.checkpoint.statesRoot.equals(tree.getRoot()).toBoolean());
  });

  it('later transfers do not change an already certified checkpoint', () => {
    const { alice, bob, chain } = genesis();
    const certified = chain.certify();
    const hash = certified.hash;
    chain.transfer(...signedTransfer(alice, bob.publicKey, 50, 0));
    assert.ok(certified.hash.equals(hash).toBoolean());
    assert.equal(certified.account(alice.publicKey)!.balance.toBigInt(), 100n);
  });

  it('a failed transfer does not record a state', () => {
    const { alice, bob, chain } = genesis();
    assert.throws(() => chain.transfer(...signedTransfer(alice, bob.publicKey, 1000, 0)));
    assert.equal(chain.pendingStates.length, 1);
  });

  it(`refuses transfers once an epoch holds ${CHECKPOINT_CAPACITY} states`, () => {
    const { alice, bob, chain } = genesis();
    for (let nonce = 0; nonce < CHECKPOINT_CAPACITY - 1; nonce++) {
      const [from, to] = nonce % 2 === 0 ? [alice, bob] : [bob, alice];
      chain.transfer(...signedTransfer(from, to.publicKey, 1, Math.floor(nonce / 2)));
    }
    assert.equal(chain.pendingStates.length, CHECKPOINT_CAPACITY);
    assert.throws(
      () => chain.transfer(...signedTransfer(alice, bob.publicKey, 1, CHECKPOINT_CAPACITY / 2)),
      expectCode('EPOCH_FULL'),
    );
    chain.certify();
    chain.transfer(...signedTransfer(alice, bob.publicKey, 1, CHECKPOINT_CAPACITY / 2));
  });
});

describe('CertifiedCheckpoint exits', () => {
  it('builds a statement for the full balance in the last state', () => {
    const { alice, bob, chain } = genesis();
    chain.transfer(...signedTransfer(alice, bob.publicKey, 15, 0));
    const certified = chain.certify();
    const statement = certified.exitStatement(bob.publicKey, Field(42));

    assert.equal(statement.amount.toBigInt(), 55n);
    assert.equal(statement.leafIndex.toBigInt(), 1n);
    assert.ok(statement.checkpointHash.equals(certified.hash).toBoolean());
    assert.ok(statement.recipient.equals(Field(42)).toBoolean());
  });

  it('prepareExit returns paths that open to the checkpoint', () => {
    const { alice, bob, chain } = genesis();
    chain.transfer(...signedTransfer(alice, bob.publicKey, 15, 0));
    const certified = chain.certify();
    const statement = certified.exitStatement(bob.publicKey, Field(42));
    const inputs = certified.prepareExit(statement, statement.sign(bob.key));

    assert.equal(inputs.statePath.calculateIndex().toBigInt(), 1n);
    assert.ok(
      inputs.statePath
        .calculateRoot(inputs.stateRoot)
        .equals(inputs.checkpoint.statesRoot)
        .toBoolean(),
    );
    assert.ok(
      inputs.accountPath.calculateRoot(inputs.account.hash()).equals(inputs.stateRoot).toBoolean(),
    );
  });

  it('rejects unknown owners and empty balances', () => {
    const { alice, bob, chain } = genesis();
    chain.transfer(...signedTransfer(bob, alice.publicKey, 40, 0));
    const certified = chain.certify();
    assert.throws(
      () => certified.exitStatement(user().publicKey, Field(1)),
      expectCode('UNKNOWN_ACCOUNT'),
    );
    assert.throws(
      () => certified.exitStatement(bob.publicKey, Field(1)),
      expectCode('NOTHING_TO_WITHDRAW'),
    );
  });

  it('rejects a statement signed by someone other than the owner', () => {
    const { alice, chain } = genesis();
    const certified = chain.certify();
    const statement = certified.exitStatement(alice.publicKey, Field(1));
    assert.throws(
      () => certified.prepareExit(statement, statement.sign(user().key)),
      expectCode('BAD_SIGNATURE'),
    );
  });

  it('rejects a statement for another checkpoint', () => {
    const { alice, chain } = genesis();
    const first = chain.certify();
    const second = chain.certify();
    const statement = first.exitStatement(alice.publicKey, Field(1));
    assert.throws(() => second.prepareExit(statement, statement.sign(alice.key)), RangeError);
  });

  it('validates its constructor arguments', () => {
    assert.throws(() => new CertifiedCheckpoint(0, [], []), RangeError);
    assert.throws(() => new CertifiedCheckpoint(0, [Field(1)], []), RangeError);
  });
});

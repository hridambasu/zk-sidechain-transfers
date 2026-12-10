/**
 * Compiles both circuits and generates real proofs. Slow (minutes), so it runs
 * separately from the unit tests:
 *
 *   npm run test:prove
 */
import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import { Field, verify } from 'o1js';
import {
  compile,
  proveExit,
  proveTransfer,
  TransferProof,
  TransferStatement,
  type VerificationKeys,
} from '../../src/index.js';
import { genesis, signedTransfer } from '../helpers.js';

describe('real proofs', () => {
  let keys: VerificationKeys;
  const { alice, bob, carol, chain } = genesis();

  before(async () => {
    keys = await compile();
  });

  it('proves and verifies a transfer that opens an account', async () => {
    const inputs = chain.transfer(...signedTransfer(alice, carol.publicKey, 30, 0));
    const proof = await proveTransfer(inputs);

    assert.ok(proof.publicInput.newRoot.equals(chain.root).toBoolean());
    assert.ok(await verify(proof, keys.transfer));
    assert.ok(await verify(proof.toJSON(), keys.transfer), 'JSON round trip');

    const restored = await TransferProof.fromJSON(proof.toJSON());
    assert.ok(restored.publicInput.txHash.equals(inputs.tx.hash()).toBoolean());
  });

  it('a transfer proof does not verify against a different statement', async () => {
    const inputs = chain.transfer(...signedTransfer(bob, alice.publicKey, 5, 0));
    const proof = await proveTransfer(inputs);

    const json = proof.toJSON();
    const forged = new TransferStatement({ ...inputs.statement, newRoot: Field(1) });
    json.publicInput = TransferStatement.toFields(forged).map(String);
    assert.equal(await verify(json, keys.transfer), false);
  });

  it('a transfer proof does not verify under the exit key', async () => {
    const inputs = chain.transfer(...signedTransfer(carol, bob.publicKey, 1, 0));
    const proof = await proveTransfer(inputs);
    assert.equal(await verify(proof.toJSON(), keys.exit), false);
  });

  it('the prover refuses invalid inputs', async () => {
    const inputs = chain.transfer(...signedTransfer(alice, bob.publicKey, 1, 1));
    const forged = {
      ...inputs,
      statement: new TransferStatement({ ...inputs.statement, newRoot: Field(1) }),
    };
    await assert.rejects(proveTransfer(forged));
  });

  it('proves and verifies an exit from the certified epoch', async () => {
    const certified = chain.certify();
    const statement = certified.exitStatement(carol.publicKey, Field(0xca401n));
    const proof = await proveExit(certified.prepareExit(statement, statement.sign(carol.key)));

    assert.equal(proof.publicInput.amount.toBigInt(), 29n);
    assert.ok(proof.publicInput.checkpointHash.equals(certified.hash).toBoolean());
    assert.ok(await verify(proof, keys.exit));
    assert.ok(await verify(proof.toJSON(), keys.exit), 'JSON round trip');
  });
});

import { Field, PrivateKey, PublicKey, Signature, Struct, UInt32, UInt64, ZkProgram } from 'o1js';
import { SignatureDomain } from '../constants.js';
import { Account } from '../model/account.js';
import { Checkpoint } from '../model/checkpoint.js';
import { domainTag } from '../model/domain.js';
import { CheckpointWitness, LedgerWitness } from '../model/merkle.js';

const EXIT_DOMAIN = domainTag(SignatureDomain.exit);

/**
 * Public input of an exit (backward transfer) proof.
 *
 * A valid proof shows that, in the last state of the checkpoint identified
 * by `checkpointHash`, the account in slot `leafIndex` belongs to `owner` and
 * holds exactly `amount`, and that `owner` authorised paying it out to
 * `recipient` on the main chain.
 *
 * The main-chain verifier should record `(checkpointHash, leafIndex)` once
 * paid, so that each account can exit at most once per checkpoint.
 */
export class ExitStatement extends Struct({
  checkpointHash: Field,
  leafIndex: Field,
  owner: PublicKey,
  /** Destination on the main chain, encoded as a field element (for example an address hash). */
  recipient: Field,
  amount: UInt64,
}) {
  /** The message the owner signs: a domain tag followed by the statement fields. */
  signingMessage(): Field[] {
    return [EXIT_DOMAIN, ...ExitStatement.toFields(this)];
  }

  /** Signs the exit request with the owner's key. */
  sign(ownerKey: PrivateKey): Signature {
    return Signature.create(ownerKey, this.signingMessage());
  }
}

/**
 * Exit circuit: withdraw an account's full balance, as of a checkpoint's last
 * state, to the main chain.
 *
 * Constraints, in order:
 *
 * 1. The private checkpoint hashes to the public `checkpointHash` and is not
 *    empty.
 * 2. `stateRoot` is the checkpoint's last state. Its leaf index must be
 *    `stateCount - 1`, so an owner cannot exit against an earlier state in
 *    which they held more.
 * 3. The owner's account is a leaf of `stateRoot` at `leafIndex`, and its
 *    balance is exactly the public, positive `amount`.
 * 4. The owner signed this exact statement, which binds `recipient` and stops
 *    anyone else from redirecting the funds.
 */
export const ExitProgram = ZkProgram({
  name: 'sidechain-exit',
  publicInput: ExitStatement,

  methods: {
    exit: {
      privateInputs: [Checkpoint, CheckpointWitness, Field, Account, LedgerWitness, Signature],

      async method(
        statement: ExitStatement,
        checkpoint: Checkpoint,
        statePath: CheckpointWitness,
        stateRoot: Field,
        account: Account,
        accountPath: LedgerWitness,
        signature: Signature,
      ) {
        // 1. Checkpoint opening.
        checkpoint
          .hash()
          .assertEquals(statement.checkpointHash, 'checkpoint does not match checkpointHash');
        checkpoint.stateCount.assertGreaterThan(UInt32.zero, 'checkpoint contains no states');

        // 2. The state is the last one in the checkpoint.
        statePath
          .calculateIndex()
          .assertEquals(
            checkpoint.stateCount.value.sub(1),
            'state is not the last state of the checkpoint',
          );
        statePath
          .calculateRoot(stateRoot)
          .assertEquals(checkpoint.statesRoot, 'state root is not in the checkpoint');

        // 3. The account exists in that state and holds exactly `amount`.
        statement.owner.isEmpty().assertFalse('owner is the empty public key');
        account.publicKey.assertEquals(statement.owner);
        accountPath
          .calculateIndex()
          .assertEquals(statement.leafIndex, 'account path does not lead to leafIndex');
        accountPath
          .calculateRoot(account.hash())
          .assertEquals(stateRoot, 'account is not in the last state');
        statement.amount.assertGreaterThan(UInt64.zero, 'nothing to withdraw');
        account.balance
          .equals(statement.amount)
          .assertTrue('amount must equal the account balance');

        // 4. Authorisation, which also binds the recipient.
        signature
          .verify(statement.owner, statement.signingMessage())
          .assertTrue('invalid owner signature');
      },
    },
  },
});

/** A proof produced by {@link ExitProgram}. */
export class ExitProof extends ZkProgram.Proof(ExitProgram) {}

import { Field, MerkleTree, PublicKey, Signature, UInt32 } from 'o1js';
import { ExitStatement } from '../circuits/exit.js';
import { CHECKPOINT_CAPACITY, CHECKPOINT_HEIGHT } from '../constants.js';
import { Account } from '../model/account.js';
import { Checkpoint } from '../model/checkpoint.js';
import { CheckpointWitness, LedgerWitness } from '../model/merkle.js';
import { Transaction } from '../model/transaction.js';
import { LedgerError } from './errors.js';
import { Amount, Ledger, TransferInputs } from './ledger.js';

/** Everything {@link ExitProgram} needs to prove one exit. */
export interface ExitInputs {
  statement: ExitStatement;
  checkpoint: Checkpoint;
  statePath: CheckpointWitness;
  stateRoot: Field;
  account: Account;
  accountPath: LedgerWitness;
  signature: Signature;
}

/**
 * A closed epoch: the {@link Checkpoint} posted to the main chain, plus the
 * data needed to prove exits against it (the epoch's state roots and the
 * ledger as of its last state).
 */
export class CertifiedCheckpoint {
  readonly checkpoint: Checkpoint;
  readonly stateRoots: readonly Field[];
  readonly #statesTree = new MerkleTree(CHECKPOINT_HEIGHT);
  readonly #finalLedger: Ledger;

  constructor(epoch: number, stateRoots: readonly Field[], finalAccounts: readonly Account[]) {
    if (stateRoots.length === 0 || stateRoots.length > CHECKPOINT_CAPACITY) {
      throw new RangeError(
        `a checkpoint holds 1-${CHECKPOINT_CAPACITY} states, got ${stateRoots.length}`,
      );
    }
    this.stateRoots = [...stateRoots];
    this.#statesTree.fill([...stateRoots]);
    this.#finalLedger = Ledger.fromSnapshot(finalAccounts);
    if (!this.#finalLedger.root.equals(this.lastStateRoot).toBoolean()) {
      throw new RangeError('final ledger does not match the last state root');
    }
    this.checkpoint = new Checkpoint({
      epoch: UInt32.from(epoch),
      statesRoot: this.#statesTree.getRoot(),
      stateCount: UInt32.from(stateRoots.length),
    });
  }

  /** The value posted to the main chain. */
  get hash(): Field {
    return this.checkpoint.hash();
  }

  /** Ledger root of the epoch's last state: the state exits are paid from. */
  get lastStateRoot(): Field {
    return this.stateRoots[this.stateRoots.length - 1]!;
  }

  /** The account owned by `owner` in the last state, if any. */
  account(owner: PublicKey): Account | undefined {
    return this.#finalLedger.get(owner);
  }

  /**
   * Builds the statement an owner signs to withdraw their full balance to
   * `recipient` on the main chain.
   */
  exitStatement(owner: PublicKey, recipient: Field): ExitStatement {
    const leafIndex = this.#finalLedger.indexOf(owner);
    if (leafIndex === undefined) {
      throw new LedgerError(
        'UNKNOWN_ACCOUNT',
        `${owner.toBase58()} has no account in this checkpoint`,
      );
    }
    const account = this.#finalLedger.at(leafIndex);
    if (account.balance.toBigInt() === 0n) {
      throw new LedgerError('NOTHING_TO_WITHDRAW', `${owner.toBase58()} has a zero balance`);
    }
    return new ExitStatement({
      checkpointHash: this.hash,
      leafIndex: Field(leafIndex),
      owner,
      recipient,
      amount: account.balance,
    });
  }

  /** Assembles the private inputs for an exit proof from a signed statement. */
  prepareExit(statement: ExitStatement, signature: Signature): ExitInputs {
    if (!statement.checkpointHash.equals(this.hash).toBoolean()) {
      throw new RangeError('statement refers to a different checkpoint');
    }
    if (!signature.verify(statement.owner, statement.signingMessage()).toBoolean()) {
      throw new LedgerError('BAD_SIGNATURE', 'signature does not verify against the owner key');
    }
    const leafIndex = Number(statement.leafIndex.toBigInt());
    const account = this.#finalLedger.at(leafIndex);
    if (!account.publicKey.equals(statement.owner).toBoolean()) {
      throw new LedgerError(
        'UNKNOWN_ACCOUNT',
        `slot ${leafIndex} is not owned by the statement's owner`,
      );
    }
    const lastIndex = this.stateRoots.length - 1;
    return {
      statement,
      checkpoint: this.checkpoint,
      statePath: new CheckpointWitness(this.#statesTree.getWitness(BigInt(lastIndex))),
      stateRoot: this.lastStateRoot,
      account,
      accountPath: this.#finalLedger.witness(leafIndex),
      signature,
    };
  }
}

/**
 * A sidechain operator. It applies signed transfers to the ledger, records the
 * state root after each one, and closes epochs into checkpoints.
 *
 * Balances enter only through the genesis ledger. Main-chain deposits
 * (forward transfers) are out of scope.
 */
export class Sidechain {
  readonly #ledger: Ledger;
  readonly #checkpoints: CertifiedCheckpoint[] = [];
  #stateRoots: Field[];

  constructor(genesis: Ledger) {
    this.#ledger = genesis.clone();
    this.#stateRoots = [this.#ledger.root];
  }

  /** Convenience constructor from `[publicKey, balance]` pairs. */
  static fromBalances(balances: Iterable<readonly [PublicKey, Amount]>): Sidechain {
    const genesis = new Ledger();
    for (const [publicKey, balance] of balances) genesis.open(publicKey, balance);
    return new Sidechain(genesis);
  }

  /** Index of the epoch currently being filled. */
  get epoch(): number {
    return this.#checkpoints.length;
  }

  /** Current ledger root. */
  get root(): Field {
    return this.#ledger.root;
  }

  /** State roots recorded so far in the current epoch, oldest first. */
  get pendingStates(): readonly Field[] {
    return this.#stateRoots;
  }

  /** Checkpoints closed so far, oldest first. */
  get checkpoints(): readonly CertifiedCheckpoint[] {
    return this.#checkpoints;
  }

  /** The current account owned by `publicKey`, if any. */
  account(publicKey: PublicKey): Account | undefined {
    return this.#ledger.get(publicKey);
  }

  /** Applies a signed transfer and returns the inputs to prove it. */
  transfer(tx: Transaction, signature: Signature): TransferInputs {
    if (this.#stateRoots.length >= CHECKPOINT_CAPACITY) {
      throw new LedgerError(
        'EPOCH_FULL',
        `an epoch holds at most ${CHECKPOINT_CAPACITY} states; certify it first`,
      );
    }
    const inputs = this.#ledger.transfer(tx, signature);
    this.#stateRoots.push(inputs.statement.newRoot);
    return inputs;
  }

  /**
   * Closes the current epoch. The returned checkpoint's last state is the
   * current ledger root, which also becomes the first state of the next epoch.
   */
  certify(): CertifiedCheckpoint {
    const certified = new CertifiedCheckpoint(
      this.epoch,
      this.#stateRoots,
      this.#ledger.snapshot(),
    );
    this.#checkpoints.push(certified);
    this.#stateRoots = [this.#ledger.root];
    return certified;
  }
}

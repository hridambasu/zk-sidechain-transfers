import { Bool, Field, MerkleTree, PublicKey, Signature, UInt32, UInt64 } from 'o1js';
import { TransferStatement } from '../circuits/transfer.js';
import { LEDGER_CAPACITY, LEDGER_HEIGHT } from '../constants.js';
import { Account } from '../model/account.js';
import { LedgerWitness } from '../model/merkle.js';
import { Transaction } from '../model/transaction.js';
import { LedgerError } from './errors.js';

/** Everything {@link TransferProgram} needs to prove one transfer. */
export interface TransferInputs {
  statement: TransferStatement;
  tx: Transaction;
  signature: Signature;
  sender: Account;
  senderPath: LedgerWitness;
  receiver: Account;
  receiverIsNew: Bool;
  receiverPath: LedgerWitness;
}

/** Amounts can be given as a bigint, a non-negative integer or a UInt64. */
export type Amount = bigint | number | UInt64;

export function toUInt64(amount: Amount): UInt64 {
  return amount instanceof UInt64 ? amount : UInt64.from(amount);
}

const MAX_BALANCE = UInt64.MAXINT().toBigInt();

/**
 * The off-chain account ledger: a Merkle tree of {@link Account} leaves plus
 * an index from public key to slot. Slots are assigned in order of first
 * appearance and never reused.
 *
 * The ledger checks every operation before applying it, and
 * {@link Ledger.transfer} returns the exact private inputs the transfer
 * circuit needs.
 */
export class Ledger {
  readonly #tree = new MerkleTree(LEDGER_HEIGHT);
  readonly #accounts: Account[] = [];
  readonly #slots = new Map<string, number>();

  /** Rebuilds a ledger from accounts listed in slot order. */
  static fromSnapshot(accounts: readonly Account[]): Ledger {
    const ledger = new Ledger();
    for (const account of accounts) ledger.#insert(account);
    return ledger;
  }

  /** Current ledger root. */
  get root(): Field {
    return this.#tree.getRoot();
  }

  /** Number of occupied slots. */
  get size(): number {
    return this.#accounts.length;
  }

  /** Slot index of the account owned by `publicKey`, if any. */
  indexOf(publicKey: PublicKey): number | undefined {
    return this.#slots.get(publicKey.toBase58());
  }

  /** The account owned by `publicKey`, if any. */
  get(publicKey: PublicKey): Account | undefined {
    const index = this.indexOf(publicKey);
    return index === undefined ? undefined : this.#accounts[index];
  }

  /** The account in slot `index`. */
  at(index: number): Account {
    const account = this.#accounts[index];
    if (account === undefined) {
      throw new LedgerError('UNKNOWN_ACCOUNT', `slot ${index} is empty`);
    }
    return account;
  }

  /** All accounts in slot order. */
  snapshot(): Account[] {
    return [...this.#accounts];
  }

  /** An independent copy of this ledger. */
  clone(): Ledger {
    return Ledger.fromSnapshot(this.#accounts);
  }

  /** Merkle path for slot `index` against the current root. */
  witness(index: number): LedgerWitness {
    return new LedgerWitness(this.#tree.getWitness(BigInt(index)));
  }

  /**
   * Opens an account with an initial balance and returns its slot. This is
   * how genesis balances (or main-chain deposits) enter the ledger; it is
   * not proven by a circuit.
   */
  open(publicKey: PublicKey, balance: Amount = 0n): number {
    return this.#insert(new Account({ publicKey, balance: toUInt64(balance), nonce: UInt32.zero }));
  }

  /**
   * Validates and applies a signed transfer. Returns the public statement and
   * private inputs for {@link TransferProgram}. On error the ledger is left
   * unchanged.
   *
   * If the receiver has no account yet, one is opened in the next free slot.
   */
  transfer(tx: Transaction, signature: Signature): TransferInputs {
    const { from, to, amount, nonce } = tx;

    if (from.isEmpty().toBoolean() || to.isEmpty().toBoolean()) {
      throw new LedgerError('EMPTY_KEY', 'sender and receiver must be non-empty public keys');
    }
    if (from.equals(to).toBoolean()) {
      throw new LedgerError('SELF_TRANSFER', 'sender and receiver must differ');
    }
    if (amount.toBigInt() === 0n) {
      throw new LedgerError('ZERO_AMOUNT', 'amount must be positive');
    }

    const senderIndex = this.indexOf(from);
    if (senderIndex === undefined) {
      throw new LedgerError('UNKNOWN_ACCOUNT', `sender ${from.toBase58()} has no account`);
    }
    const sender = this.at(senderIndex);
    if (sender.nonce.toBigint() !== nonce.toBigint()) {
      throw new LedgerError(
        'BAD_NONCE',
        `expected nonce ${sender.nonce.toString()}, got ${nonce.toString()}`,
      );
    }
    if (sender.balance.toBigInt() < amount.toBigInt()) {
      throw new LedgerError(
        'INSUFFICIENT_BALANCE',
        `balance ${sender.balance.toString()} is less than ${amount.toString()}`,
      );
    }
    if (!signature.verify(from, tx.signingMessage()).toBoolean()) {
      throw new LedgerError('BAD_SIGNATURE', 'signature does not verify against the sender key');
    }

    const existingReceiver = this.indexOf(to);
    const receiverIsNew = existingReceiver === undefined;
    const receiverIndex = existingReceiver ?? this.#accounts.length;
    if (receiverIsNew && receiverIndex >= LEDGER_CAPACITY) {
      throw new LedgerError('LEDGER_FULL', `the ledger holds at most ${LEDGER_CAPACITY} accounts`);
    }
    const receiver = receiverIsNew ? Account.fresh(to) : this.at(receiverIndex);
    if (receiver.balance.toBigInt() + amount.toBigInt() > MAX_BALANCE) {
      throw new LedgerError('BALANCE_OVERFLOW', 'receiver balance would exceed the UInt64 range');
    }

    // All checks passed: apply the two leaf updates, capturing each path
    // against the tree it is checked against inside the circuit.
    const oldRoot = this.root;
    const senderPath = this.witness(senderIndex);
    this.#set(senderIndex, sender.debit(amount));

    const receiverPath = this.witness(receiverIndex);
    if (receiverIsNew) this.#slots.set(to.toBase58(), receiverIndex);
    this.#set(receiverIndex, receiver.credit(amount));

    return {
      statement: new TransferStatement({ oldRoot, newRoot: this.root, txHash: tx.hash() }),
      tx,
      signature,
      sender,
      senderPath,
      receiver,
      receiverIsNew: Bool(receiverIsNew),
      receiverPath,
    };
  }

  #insert(account: Account): number {
    const { publicKey } = account;
    if (publicKey.isEmpty().toBoolean()) {
      throw new LedgerError('EMPTY_KEY', 'cannot open an account for the empty public key');
    }
    if (this.indexOf(publicKey) !== undefined) {
      throw new LedgerError('DUPLICATE_ACCOUNT', `${publicKey.toBase58()} already has an account`);
    }
    const index = this.#accounts.length;
    if (index >= LEDGER_CAPACITY) {
      throw new LedgerError('LEDGER_FULL', `the ledger holds at most ${LEDGER_CAPACITY} accounts`);
    }
    this.#slots.set(publicKey.toBase58(), index);
    this.#set(index, account);
    return index;
  }

  #set(index: number, account: Account): void {
    this.#accounts[index] = account;
    this.#tree.setLeaf(BigInt(index), account.hash());
  }
}

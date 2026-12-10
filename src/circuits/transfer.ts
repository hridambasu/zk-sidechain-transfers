import { Bool, Field, Provable, Signature, Struct, UInt32, UInt64, ZkProgram } from 'o1js';
import { Account } from '../model/account.js';
import { LedgerWitness } from '../model/merkle.js';
import { Transaction } from '../model/transaction.js';

/**
 * Public input of a transfer proof.
 *
 * A valid proof shows that some transaction committed to by `txHash`, signed
 * by its sender, moves the ledger from `oldRoot` to `newRoot`. Balances,
 * nonces and Merkle paths stay private.
 */
export class TransferStatement extends Struct({
  oldRoot: Field,
  newRoot: Field,
  txHash: Field,
}) {}

/**
 * Private transfer circuit.
 *
 * Constraints, in order:
 *
 * 1. The transaction is well formed: both keys are non-empty, sender and
 *    receiver differ, the amount is positive, and `txHash` commits to it.
 * 2. The sender signed it.
 * 3. The sender's account is a leaf of `oldRoot`, its nonce matches the
 *    transaction and its balance covers the amount.
 * 4. Debiting the sender gives an intermediate root. The receiver's slot is a
 *    leaf of that root, either an existing account or an empty slot that a
 *    fresh account is opened in.
 * 5. Crediting the receiver gives exactly `newRoot`.
 *
 * The receiver's path is checked against the intermediate root rather than
 * `oldRoot`, so the two updates compose correctly even when the sender's and
 * receiver's paths share nodes.
 */
export const TransferProgram = ZkProgram({
  name: 'sidechain-transfer',
  publicInput: TransferStatement,

  methods: {
    transfer: {
      privateInputs: [Transaction, Signature, Account, LedgerWitness, Account, Bool, LedgerWitness],

      async method(
        statement: TransferStatement,
        tx: Transaction,
        signature: Signature,
        sender: Account,
        senderPath: LedgerWitness,
        receiver: Account,
        receiverIsNew: Bool,
        receiverPath: LedgerWitness,
      ) {
        // 1. Well-formed transaction, bound to the public statement.
        tx.from.isEmpty().assertFalse('sender is the empty public key');
        tx.to.isEmpty().assertFalse('receiver is the empty public key');
        tx.from.equals(tx.to).assertFalse('sender and receiver must differ');
        tx.amount.assertGreaterThan(UInt64.zero, 'amount must be positive');
        tx.hash().assertEquals(statement.txHash, 'txHash does not commit to this transaction');

        // 2. Authorisation.
        signature.verify(tx.from, tx.signingMessage()).assertTrue('invalid sender signature');

        // 3. Sender account in the old state.
        sender.publicKey.assertEquals(tx.from);
        senderPath
          .calculateRoot(sender.hash())
          .assertEquals(statement.oldRoot, 'sender account is not in the old state');
        sender.nonce.equals(tx.nonce).assertTrue('nonce does not match the sender account');
        sender.balance.assertGreaterThanOrEqual(tx.amount, 'insufficient balance');

        // 4. Debit the sender, then locate the receiver slot in the intermediate state.
        const intermediateRoot = senderPath.calculateRoot(sender.debit(tx.amount).hash());

        receiver.publicKey.assertEquals(tx.to);
        receiverIsNew
          .not()
          .or(receiver.balance.equals(UInt64.zero).and(receiver.nonce.equals(UInt32.zero)))
          .assertTrue('a newly opened account must start empty');
        const receiverLeaf = Provable.if(receiverIsNew, Field(0), receiver.hash());
        receiverPath
          .calculateRoot(receiverLeaf)
          .assertEquals(intermediateRoot, 'receiver slot is not in the intermediate state');
        receiverPath
          .calculateIndex()
          .assertNotEquals(senderPath.calculateIndex(), 'sender and receiver share a slot');

        // 5. Credit the receiver and check the resulting root.
        receiverPath
          .calculateRoot(receiver.credit(tx.amount).hash())
          .assertEquals(statement.newRoot, 'newRoot does not match the updated ledger');
      },
    },
  },
});

/** A proof produced by {@link TransferProgram}. */
export class TransferProof extends ZkProgram.Proof(TransferProgram) {}

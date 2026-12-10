import { Bool, Cache, Field, Provable, Signature, VerificationKey } from 'o1js';
import { ExitProgram, ExitProof, ExitStatement } from './circuits/exit.js';
import { TransferProgram, TransferProof, TransferStatement } from './circuits/transfer.js';
import { Account } from './model/account.js';
import { Checkpoint } from './model/checkpoint.js';
import { CheckpointWitness, LedgerWitness } from './model/merkle.js';
import { Transaction } from './model/transaction.js';
import type { TransferInputs } from './state/ledger.js';
import type { ExitInputs } from './state/sidechain.js';

export interface VerificationKeys {
  transfer: VerificationKey;
  exit: VerificationKey;
}

export interface CompileOptions {
  /** Where to cache prover and verifier keys. Defaults to o1js's file-system cache. */
  cache?: Cache;
}

/**
 * Compiles both circuits and returns their verification keys. Compiling is
 * the slow, one-off step; later calls reuse the cached keys.
 */
export async function compile(options: CompileOptions = {}): Promise<VerificationKeys> {
  const { verificationKey: transfer } = await TransferProgram.compile({ cache: options.cache });
  const { verificationKey: exit } = await ExitProgram.compile({ cache: options.cache });
  return {
    transfer: new VerificationKey(transfer),
    exit: new VerificationKey(exit),
  };
}

/** Proves a transfer. Requires {@link compile} to have run. */
export async function proveTransfer(inputs: TransferInputs): Promise<TransferProof> {
  const { proof } = await TransferProgram.transfer(
    inputs.statement,
    inputs.tx,
    inputs.signature,
    inputs.sender,
    inputs.senderPath,
    inputs.receiver,
    inputs.receiverIsNew,
    inputs.receiverPath,
  );
  return proof;
}

/** Proves an exit. Requires {@link compile} to have run. */
export async function proveExit(inputs: ExitInputs): Promise<ExitProof> {
  const { proof } = await ExitProgram.exit(
    inputs.statement,
    inputs.checkpoint,
    inputs.statePath,
    inputs.stateRoot,
    inputs.account,
    inputs.accountPath,
    inputs.signature,
  );
  return proof;
}

/**
 * Runs the transfer circuit on `inputs` with full constraint checking but
 * without generating a proof. Rejects with the circuit's assertion message
 * if any constraint fails. Takes seconds rather than the tens of seconds a
 * proof takes, and needs no compilation.
 */
export async function checkTransfer(inputs: TransferInputs): Promise<void> {
  await Provable.runAndCheck(async () => {
    await TransferProgram.rawMethods.transfer(
      Provable.witness(TransferStatement, () => inputs.statement),
      Provable.witness(Transaction, () => inputs.tx),
      Provable.witness(Signature, () => inputs.signature),
      Provable.witness(Account, () => inputs.sender),
      Provable.witness(LedgerWitness, () => inputs.senderPath),
      Provable.witness(Account, () => inputs.receiver),
      Provable.witness(Bool, () => inputs.receiverIsNew),
      Provable.witness(LedgerWitness, () => inputs.receiverPath),
    );
  });
}

/** Exit-circuit counterpart of {@link checkTransfer}. */
export async function checkExit(inputs: ExitInputs): Promise<void> {
  await Provable.runAndCheck(async () => {
    await ExitProgram.rawMethods.exit(
      Provable.witness(ExitStatement, () => inputs.statement),
      Provable.witness(Checkpoint, () => inputs.checkpoint),
      Provable.witness(CheckpointWitness, () => inputs.statePath),
      Provable.witness(Field, () => inputs.stateRoot),
      Provable.witness(Account, () => inputs.account),
      Provable.witness(LedgerWitness, () => inputs.accountPath),
      Provable.witness(Signature, () => inputs.signature),
    );
  });
}

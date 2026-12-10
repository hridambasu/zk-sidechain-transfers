# Changelog

## 0.2.0 (2026-12-10)

Rewrite in o1js.

- Transfer circuit over a Merkle ledger, with sender signatures, nonces,
  empty-key and self-transfer checks, and opening of new receiver accounts.
- Exit circuit that proves an account's balance in a checkpoint's last state
  and binds the payout to an owner-signed recipient.
- Off-chain ledger and sidechain operator that validate operations and build
  circuit inputs; epochs and checkpoints.
- Unit tests that run both circuits against honest and forged inputs, real-proof
  integration tests, demo and analysis scripts, CI.

## 0.1.0 (2020-09-02)

ReasonML prototypes `ptx` (private transfer) and `backward_transfer` (exit) on
`snarky_universe` and the native SnarkyJS bindings.

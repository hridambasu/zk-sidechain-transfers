/* Boilerplate importing snarky functions */
module Universe = (val Snarky_universe.default());
open! Universe.Impl;
open! Universe;

let statement = InputSpec.[ (module Field), (module Field), (module Field), (module Hash)];

/* we don't need the witness to be a field element */
module Witness = Field;

let assertBalance = (sender_bal, trans_amt) => {
  let sender_bal_bits = Field.toBits(sender_bal);
  let trans_amt_bits = Field.toBits(trans_amt);
  Bool.assertTrue(
    Integer.(>)(Integer.ofBits(sender_bal_bits), Integer.ofBits(trans_amt_bits))
  );
};

/* This is the definition of our zk-SNARK. We are saying
  "Sender's balance is greater than or equal to the transfer amount." */
let main = (sender_balance: Witness.t, sender_addr, recv_addr, transfer_amount, h, ()) => {
    Field.assertEqual(Hash.hash([| sender_addr, recv_addr, transfer_amount |]), h);
    assertBalance(sender_balance, transfer_amount);
};
  

/* Finally we call runMain which sets our program up for use with
   snarkyjs */
runMain(statement, (module Witness), main);

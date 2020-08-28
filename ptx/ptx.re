/* Boilerplate importing snarky functions */
module Universe = (val Snarky_universe.default());
open! Universe.Impl;
open! Universe;

let statement = InputSpec.[ (module Hash), (module Hash), (module Field), (module Hash)];

module Witness = Field;

let assertBalance = (sender_bal, trans_amt) => {
    let bal_bits = Field.toBits(sender_bal);
    let trans_bits = Field.toBits(trans_amt);
    let i = 0;
    let bitlen = Array.length(bal_bits) - 1;
    for (i in bitlen downto 0) {
        Bool.assertEqual(bal_bits[i], trans_bits[i]);
    };
    Bool.assertTrue(bal_bits[i]);
    if(i >= 0){
        Bool.all([ bal_bits[i], Bool.negate(trans_bits[i]) ]); 
    };
    Bool.assertEqual(1, 1);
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

const { bn128 } = require('snarkyjs-crypto');
const Snarky = require('snarkyjs');
const snarky = new Snarky("./ptx.exe");

const transfer_amount = bn128.Field.ofInt(20);
const sender_old_balance = bn128.Field.ofInt(100);
const sender_new_balance = bn128.Field.ofInt(80);
const receiver_old_balance = bn128.Field.ofInt(40);
const receiver_new_balance = bn128.Field.ofInt(60);
const sender_addr = bn128.Hash.hash(bn128.Field.ofInt(0x0123387724615b281982302BD8e1B243e0B10176));
const recv_addr = bn128.Hash.hash(bn128.Field.ofInt(0x0123387724615b281982302BD8e1B243e0B10177));
const hash_tx = bn128.Hash.hash([sender_addr, recv_addr, transfer_amount]);

const statement = [sender_addr, recv_addr, transfer_amount, hash_tx];

const witness = [[sender_old_balance.toString(), sender_new_balance.toString()],
                 [receiver_old_balance.toString(), receiver_new_balance.toString()]];

snarky.prove({
    statement: statement,
    witness: witness
}).then((proof) => {
    console.log("Created proof:\n" + proof + "\n");
    return snarky.verify({
        statement: statement,
        proof: proof
    });
}, console.log).then((verified) => {
    console.log("Was the proof verified? " + verified);
    if (verified) {
        process.exit(0);
    } else {
        process.exit(1);
    }
}, () => { process.exit(1); });

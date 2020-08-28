const { bn128 } = require('snarkyjs-crypto');
const Snarky = require('snarkyjs');
const snarky = new Snarky("./ptx.exe");

const transfer_amount = bn128.Field.ofInt(5);
const sender_balance = bn128.Field.ofInt(10);
const sender_addr = Hash.hash("sender");
const recv_addr = Hash.hash("receiver");
const hash_tx = Hash.hash([sender_addr, recv_addr, transfer_amount]);

//const statement = [bn128.Hash.hash([preImage])];

const statement = [sender_addr, recv_addr, transfer_amount, hash_tx];

snarky.prove({
    statement: statement,
    witness: sender_balance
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

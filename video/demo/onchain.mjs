// Reads one order back from BNB testnet and prints what the chain knows about it.
// Usage: node onchain.mjs <transaction hash>
import fs from 'node:fs';
import { createRequire } from 'node:module';

const { createPublicClient, decodeFunctionData, http } = createRequire(new URL('../../web/package.json', import.meta.url))('viem');
const source = fs.readFileSync(new URL('../../web/src/abi.ts', import.meta.url), 'utf8');
const abi = (0, eval)(source.match(/export const clearinghouseAbi = (\[[\s\S]*?\]) as const/)[1]);
const chain = createPublicClient({ transport: http('https://bsc-testnet-rpc.publicnode.com') });

const hash = process.argv[2];
const [receipt, tx, id] = await Promise.all([chain.getTransactionReceipt({ hash }), chain.getTransaction({ hash }), chain.getChainId()]);
const { functionName, args } = decodeFunctionData({ abi, data: tx.input });
const [series, price, direction, quantity, collateral] = args;
const row = (name, value, colour) => console.log(`  ${name.padEnd(12)}${colour ? `\x1b[38;5;${colour}m${value}\x1b[0m` : value}`);

console.log();
row('Network', `BNB testnet, chain ${id}`);
row('Block', receipt.blockNumber.toLocaleString('en'));
row('Status', receipt.status, 115);
row('Contract', tx.to);
row('Call', `${functionName}, series ${series}`);
row('Entry price', `$${(Number(price) / 1e6).toFixed(4)}`);
console.log('\n  Encrypted by the trader\n');
row('Direction', direction, 216);
row('Quantity', quantity, 216);
row('Collateral', collateral, 216);
console.log();

import fs from 'node:fs';
import path from 'node:path';
import {
  createPublicClient,
  createWalletClient,
  http,
  formatEther,
  parseAbi,
  keccak256,
  toBytes,
  type Address,
  type Hex,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';
import { createFhevmClient, initFhevmRuntime, setFhevmRuntimeConfig } from '@fhevm/sdk/viem';
import { bscTestnet as fheBscTestnet, sepolia as fheSepolia } from '@fhevm/sdk/chains';
import { sepolia } from 'viem/chains';

const RPC = process.env.BSC_TESTNET_RPC_URL || 'https://bsc-testnet-rpc.publicnode.com';
const SECRETS = path.resolve(import.meta.dirname, '../../.secrets');
const OUT = path.resolve(import.meta.dirname, '../../docs/testnet-flow.json');
const VAULT = '0x67400C535591d8Dd6cF7211a89A2eb816Fd45040' as Address;
const CUSDC = '0xbD875FBC6048461f703691793049Da082CeF9e78' as Address;
const USDC = '0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC' as Address;
const USD = (d: number) => BigInt(Math.round(d * 1_000_000));
const fromUnits = (u: bigint | number | boolean) => Number(u) / 1_000_000;

function key(name: string): Hex {
  return fs.readFileSync(path.join(SECRETS, name + '.key'), 'utf8').trim() as Hex;
}

const accounts = {
  owner: privateKeyToAccount(key('deployer')),
  agent: privateKeyToAccount(key('agent')),
  meridian: privateKeyToAccount(key('meridian')),
  clearsky: privateKeyToAccount(key('clearsky')),
  pulsegrid: privateKeyToAccount(key('pulsegrid')),
  auditor: privateKeyToAccount(key('auditor')),
};

const pub = createPublicClient({ chain: bscTestnet, transport: http(RPC) });
const wallet = (a: (typeof accounts)['owner']) =>
  createWalletClient({ account: a, chain: bscTestnet, transport: http(RPC) });

const vaultAbi = JSON.parse(
  fs.readFileSync(path.resolve(import.meta.dirname, '../artifacts/contracts/QuotaSealVault.sol/QuotaSealVault.json'), 'utf8')
).abi;
const erc20Abi = parseAbi([
  'function mint(address to, uint256 amount)',
  'function approve(address spender, uint256 amount) returns (bool)',
  'function balanceOf(address) view returns (uint256)',
  'function allowance(address, address) view returns (uint256)',
]);
const cusdcAbi = parseAbi([
  'function wrap(address to, uint256 amount) returns (bytes32)',
  'function confidentialBalanceOf(address account) view returns (bytes32)',
]);

const txs: any[] = [];
async function send(step: string, who: keyof typeof accounts, req: any) {
  const w = wallet(accounts[who]);
  const hash = await w.writeContract(req);
  const rc = await pub.waitForTransactionReceipt({ hash });
  const cost = rc.gasUsed * rc.effectiveGasPrice;
  const rec = {
    step,
    from: accounts[who].address,
    role: who,
    txHash: hash,
    blockNumber: rc.blockNumber.toString(),
    status: rc.status,
    gasUsed: rc.gasUsed.toString(),
    costTbnb: formatEther(cost),
    bscscan: 'https://testnet.bscscan.com/tx/' + hash,
  };
  txs.push(rec);
  console.log(step, '|', hash, '|', rc.status, '| gas', rc.gasUsed.toString(), '|', formatEther(cost), 'tBNB');
  if (rc.status !== 'success') throw new Error('tx failed: ' + step);
  return rc;
}

async function main() {
  setFhevmRuntimeConfig({});
  await initFhevmRuntime();
  const sepoliaClient = createPublicClient({ chain: sepolia, transport: http(process.env.SEPOLIA_RPC_URL || 'https://ethereum-sepolia-rpc.publicnode.com') });
  const fhevm: any = createFhevmClient({ publicClient: pub as any, chain: fheBscTestnet, options: { keyVerification: { chain: fheSepolia, client: sepoliaClient as any } } });

  async function enc(value: bigint, contractAddress: Address, user: Address) {
    const r = await fhevm.encryptValue({ value: { type: 'euint64', value }, contractAddress, userAddress: user });
    const ev = r.encryptedValue;
    const handle = typeof ev === 'string' ? ev : ev.encryptedValue ?? ev.handle ?? ev.value;
    return { handle: handle as Hex, proof: r.inputProof as Hex };
  }

  const startBal = await pub.getBalance({ address: accounts.owner.address });
  console.log('owner balance start', formatEther(startBal));

  // 1. Fund the agent wallet with a little tBNB for gas
  {
    const hash = await wallet(accounts.owner).sendTransaction({ to: accounts.agent.address, value: 10n ** 16n });
    const rc = await pub.waitForTransactionReceipt({ hash });
    txs.push({ step: 'Fund agent wallet with 0.01 tBNB', from: accounts.owner.address, role: 'owner', txHash: hash, blockNumber: rc.blockNumber.toString(), status: rc.status, gasUsed: rc.gasUsed.toString(), costTbnb: formatEther(rc.gasUsed * rc.effectiveGasPrice), bscscan: 'https://testnet.bscscan.com/tx/' + hash });
    console.log('fund agent', hash, rc.status);
  }

  // 2. Mint mock USDC, approve, wrap into cUSDCMock held by the vault
  await send('Mint 2,500 USDCMock to owner', 'owner', { address: USDC, abi: erc20Abi, functionName: 'mint', args: [accounts.owner.address, USD(2500)] });
  await send('Approve cUSDCMock wrapper to spend 2,500 USDCMock', 'owner', { address: USDC, abi: erc20Abi, functionName: 'approve', args: [CUSDC, USD(2500)] });
  await send('Wrap 2,500 USDCMock -> cUSDCMock, minted to QuotaSealVault', 'owner', { address: CUSDC, abi: cusdcAbi, functionName: 'wrap', args: [VAULT, USD(2500)] });

  // 3. Encrypted monthly budget $1,200
  {
    const e = await enc(USD(1200), VAULT, accounts.owner.address);
    await send('Set encrypted monthly budget = $1,200', 'owner', { address: VAULT, abi: vaultAbi, functionName: 'setMonthlyBudget', args: [e.handle, e.proof] });
  }

  // 4. Providers with encrypted caps
  const providers = [
    { id: 'meridian', name: 'Meridian SEC Filings API', category: 'US Equities & 10-K/10-Q', city: 'New York, NY', cap: 400 },
    { id: 'clearsky', name: 'ClearSky US Freight Telemetry', category: 'US Supply Chain & Weather', city: 'Chicago, IL', cap: 550 },
    { id: 'pulsegrid', name: 'PulseGrid US Retail Foot-Traffic', category: 'US Consumer Analytics', city: 'Austin, TX', cap: 450 },
  ] as const;
  for (const p of providers) {
    const e = await enc(USD(p.cap), VAULT, accounts.owner.address);
    await send(`Configure ${p.name} with encrypted cap = $${p.cap}`, 'owner', {
      address: VAULT, abi: vaultAbi, functionName: 'configureProvider',
      args: [accounts[p.id].address, p.name, p.category, true, e.handle, e.proof],
    });
  }

  // 5. Agent payments
  const plan = [
    { vendor: 'meridian', amount: 260, memoTag: 'SEC-10K-RETAIL-Q4', invoice: 'US-MERIDIAN-2026-1041', rationale: 'Pull Q4 2026 SEC 10-K filings for top 12 US retail chains to benchmark inventory turns.' },
    { vendor: 'clearsky', amount: 480, memoTag: 'US-FREIGHT-CORRIDOR', invoice: 'US-CLEARSKY-2026-8820', rationale: 'Acquire I-80 and I-10 Midwest-to-West-Coast truckload spot rates and winter weather delays.' },
    { vendor: 'meridian', amount: 220, memoTag: 'SEC-8K-MNA-ALERT', invoice: 'US-MERIDIAN-2026-1049', rationale: 'Deep-dive SEC 8-K M&A feed ($220) - exceeds Meridian remaining $140 cap.' },
    { vendor: 'pulsegrid', amount: 310, memoTag: 'US-MALL-FOOTFALL', invoice: 'US-PULSEGRID-2026-3315', rationale: 'December US metro shopping-center foot-traffic panel across 25 US MSAs.' },
    { vendor: 'clearsky', amount: 200, memoTag: 'US-RAIL-INTERMODAL', invoice: 'US-CLEARSKY-2026-8831', rationale: 'US rail intermodal rate history ($200) - exceeds the remaining $150 monthly budget.' },
  ] as const;
  for (let i = 0; i < plan.length; i++) {
    const p = plan[i];
    const e = await enc(USD(p.amount), VAULT, accounts.agent.address);
    await send(`Agent payment #${i}: $${p.amount} to ${p.vendor} (${p.memoTag})`, 'agent', {
      address: VAULT, abi: vaultAbi, functionName: 'executeConfidentialPayment',
      args: [accounts[p.vendor].address, e.handle, e.proof, p.memoTag, keccak256(toBytes(p.invoice))],
    });
  }

  // 6. Auditor grant (7 days)
  await send('Grant auditor access for 7 days', 'owner', { address: VAULT, abi: vaultAbi, functionName: 'grantAuditorAccess', args: [accounts.auditor.address, 7n * 86400n] });

  const endBal = await pub.getBalance({ address: accounts.owner.address });
  console.log('owner balance end', formatEther(endBal));
  fs.writeFileSync(OUT, JSON.stringify({ vault: VAULT, txs }, null, 2) + '\n');
  console.log('saved', OUT);
}

main().catch((e) => {
  console.error('FLOW ERROR:', e?.shortMessage || e?.message || e);
  process.exit(1);
});

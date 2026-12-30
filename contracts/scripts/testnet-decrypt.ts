import fs from 'node:fs';
import path from 'node:path';
import { createPublicClient, http, parseAbi, formatEther, type Address, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bscTestnet, sepolia } from 'viem/chains';
import { createFhevmClient, initFhevmRuntime, setFhevmRuntimeConfig } from '@fhevm/sdk/viem';
import { bscTestnet as fheBscTestnet, sepolia as fheSepolia } from '@fhevm/sdk/chains';

const RPC = process.env.BSC_TESTNET_RPC_URL || 'https://bsc-testnet-rpc.publicnode.com';
const SECRETS = path.resolve(import.meta.dirname, '../../.secrets');
const FLOW = path.resolve(import.meta.dirname, '../../docs/testnet-flow.json');
const VAULT = '0x67400C535591d8Dd6cF7211a89A2eb816Fd45040' as Address;
const CUSDC = '0xbD875FBC6048461f703691793049Da082CeF9e78' as Address;
const ZERO = '0x' + '0'.repeat(64);

function key(name: string): Hex {
  return fs.readFileSync(path.join(SECRETS, name + '.key'), 'utf8').trim() as Hex;
}
const accounts: Record<string, ReturnType<typeof privateKeyToAccount>> = {
  owner: privateKeyToAccount(key('deployer')),
  agent: privateKeyToAccount(key('agent')),
  meridian: privateKeyToAccount(key('meridian')),
  clearsky: privateKeyToAccount(key('clearsky')),
  pulsegrid: privateKeyToAccount(key('pulsegrid')),
  auditor: privateKeyToAccount(key('auditor')),
};

const pub = createPublicClient({ chain: bscTestnet, transport: http(RPC) });
const vaultAbi = JSON.parse(
  fs.readFileSync(path.resolve(import.meta.dirname, '../artifacts/contracts/QuotaSealVault.sol/QuotaSealVault.json'), 'utf8')
).abi;

async function readAs(role: string, functionName: string, args: any[] = []) {
  return pub.readContract({ address: VAULT, abi: vaultAbi, functionName, args, account: accounts[role].address } as any);
}

async function main() {
  setFhevmRuntimeConfig({});
  await initFhevmRuntime();
  const sepoliaClient = createPublicClient({ chain: sepolia, transport: http(process.env.SEPOLIA_RPC_URL || 'https://ethereum-sepolia-rpc.publicnode.com') });
  const fhevm: any = createFhevmClient({ publicClient: pub as any, chain: fheBscTestnet, options: { keyVerification: { chain: fheSepolia, client: sepoliaClient as any } } });

  const permits: Record<string, any> = {};
  async function permitFor(role: string) {
    if (permits[role]) return permits[role];
    const transportKeyPair = await fhevm.generateTransportKeyPair();
    const signedPermit = await fhevm.signDecryptionPermit({
      contractAddresses: [VAULT, CUSDC],
      startTimestamp: Math.floor(Date.now() / 1000) - 60,
      durationSeconds: 86400,
      signerAddress: accounts[role].address,
      signer: accounts[role],
      transportKeyPair,
    });
    permits[role] = { transportKeyPair, signedPermit };
    return permits[role];
  }

  async function decrypt(role: string, handle: string, type: 'euint64' | 'ebool', contract: Address = VAULT) {
    if (!handle || handle === ZERO) return { ok: false, error: 'handle hidden by contract getter (zeroed)' };
    try {
      const { transportKeyPair, signedPermit } = await permitFor(role);
      const res = await fhevm.decryptValues({
        encryptedValues: [handle],
        contractAddress: contract,
        transportKeyPair,
        signedPermit,
      });
      const v = res[0];
      const value = typeof v === 'object' && v !== null && 'value' in v ? (v as any).value : v;
      return { ok: true, value: typeof value === 'bigint' ? value.toString() : value };
    } catch (e: any) {
      return { ok: false, error: String(e?.shortMessage || e?.message || e).slice(0, 160) };
    }
  }

  const usd = (r: any) => (r.ok ? Number(r.value) / 1_000_000 : null);
  const out: any = { vault: VAULT, token: CUSDC, decryptedAt: new Date().toISOString(), roles: {}, payments: [], balances: {} };

  const paymentCount = Number(await pub.readContract({ address: VAULT, abi: vaultAbi, functionName: 'getPaymentCount' }));
  const auditorExpiresAt = (await pub.readContract({ address: VAULT, abi: vaultAbi, functionName: 'auditorExpiresAt' })) as bigint;
  const auditorActive = await pub.readContract({ address: VAULT, abi: vaultAbi, functionName: 'isAuditorActive' });
  out.paymentCount = paymentCount;
  out.auditor = { address: accounts.auditor.address, expiresAt: auditorExpiresAt.toString(), expiresAtIso: new Date(Number(auditorExpiresAt) * 1000).toISOString(), active: auditorActive };

  // Budget handles as seen by owner & auditor
  for (const role of ['owner', 'auditor', 'agent', 'meridian']) {
    try {
      const [b, s] = (await readAs(role, 'getEncryptedBudgetHandles')) as [Hex, Hex];
      const db = await decrypt(role, b, 'euint64');
      const ds = await decrypt(role, s, 'euint64');
      out.roles[role] = { ...(out.roles[role] || {}), budgetGetter: 'allowed', budgetHandle: b, spentHandle: s, budgetUsd: usd(db), spentUsd: usd(ds), budgetDecrypt: db.ok, spentDecrypt: ds.ok };
    } catch (e: any) {
      out.roles[role] = { ...(out.roles[role] || {}), budgetGetter: 'reverted: ' + String(e?.message || '').match(/UnauthorizedRole|AuditorAccessExpired/)?.[0] };
    }
  }

  // Provider caps as seen by owner
  out.providers = [];
  const names: Record<string, string> = { meridian: 'Meridian SEC Filings API', clearsky: 'ClearSky US Freight Telemetry', pulsegrid: 'PulseGrid US Retail Foot-Traffic' };
  for (const id of ['meridian', 'clearsky', 'pulsegrid']) {
    const [cap, spent] = (await readAs('owner', 'getProviderEncryptedHandles', [accounts[id].address])) as [Hex, Hex];
    const dc = await decrypt('owner', cap, 'euint64');
    const ds = await decrypt('owner', spent, 'euint64');
    const dProv = await decrypt(id, cap, 'euint64');
    out.providers.push({ id, name: names[id], address: accounts[id].address, capHandle: cap, spentHandle: spent, capUsd: usd(dc), spentUsd: usd(ds), providerCanDecryptOwnCap: dProv.ok });
  }

  // Payments: each role's view
  for (let i = 0; i < paymentCount; i++) {
    const meta = (await pub.readContract({ address: VAULT, abi: vaultAbi, functionName: 'getPaymentPublicMeta', args: [BigInt(i)] })) as any[];
    const providerAddr = String(meta[2]).toLowerCase();
    const providerId = Object.keys(accounts).find((k) => accounts[k].address.toLowerCase() === providerAddr)!;
    const row: any = { id: i, cycle: Number(meta[1]), provider: providerId, providerAddress: meta[2], timestamp: Number(meta[3]), memoHash: meta[4], memoTag: meta[5], views: {} };
    for (const role of ['owner', 'auditor', 'agent', 'meridian', 'clearsky', 'pulsegrid']) {
      try {
        const h = (await readAs(role, 'getPaymentEncryptedHandles', [BigInt(i)])) as Hex[];
        const view: any = { getter: 'allowed', handles: { requestedAmount: h[0], settledAmount: h[1], paid: h[2], remainingBudgetAfter: h[3], remainingProviderCapAfter: h[4] } };
        const dr = await decrypt(role, h[0], 'euint64');
        const ds = await decrypt(role, h[1], 'euint64');
        const dp = await decrypt(role, h[2], 'ebool');
        const db = await decrypt(role, h[3], 'euint64');
        const dc = await decrypt(role, h[4], 'euint64');
        view.requestedUsd = usd(dr);
        view.settledUsd = usd(ds);
        view.paid = dp.ok ? Boolean(dp.value) : null;
        view.remainingBudgetUsd = usd(db);
        view.remainingProviderCapUsd = usd(dc);
        view.decrypt = { requested: dr.ok, settled: ds.ok, paid: dp.ok, remainingBudget: db.ok, remainingCap: dc.ok };
        row.views[role] = view;
      } catch (e: any) {
        row.views[role] = { getter: 'reverted: ' + (String(e?.shortMessage || e?.message).match(/UnauthorizedRole|AuditorAccessExpired/)?.[0] || 'error') };
      }
    }
    out.payments.push(row);
    console.log('payment', i, providerId, meta[5], JSON.stringify(Object.fromEntries(Object.entries(row.views).map(([k, v]: any) => [k, v.getter === 'allowed' ? { req: v.requestedUsd, settled: v.settledUsd, paid: v.paid, remB: v.remainingBudgetUsd, remC: v.remainingProviderCapUsd } : v.getter]))));
  }

  // cUSDCMock balances (token contract handles)
  const balAbi = parseAbi(['function confidentialBalanceOf(address account) view returns (bytes32)']);
  for (const id of ['meridian', 'clearsky', 'pulsegrid']) {
    const h = (await pub.readContract({ address: CUSDC, abi: balAbi, functionName: 'confidentialBalanceOf', args: [accounts[id].address] })) as Hex;
    const own = await decrypt(id, h, 'euint64', CUSDC);
    out.balances[id] = { handle: h, balanceUsd: usd(own), decryptedBy: id, ok: own.ok };
  }
  {
    const h = (await pub.readContract({ address: CUSDC, abi: balAbi, functionName: 'confidentialBalanceOf', args: [VAULT] })) as Hex;
    const o = await decrypt('owner', h, 'euint64', CUSDC);
    out.balances.vault = { handle: h, balanceUsd: usd(o), decryptedBy: 'owner', ok: o.ok, note: o.ok ? '' : 'vault balance handle is only ACL-allowed to the vault contract itself' };
  }

  const flow = JSON.parse(fs.readFileSync(FLOW, 'utf8'));
  flow.decryption = out;
  flow.roles = Object.fromEntries(Object.entries(accounts).map(([k, a]) => [k, a.address]));
  fs.writeFileSync(FLOW, JSON.stringify(flow, null, 2) + '\n');
  console.log(JSON.stringify({ roles: out.roles, providers: out.providers, balances: out.balances, auditor: out.auditor }, null, 1));
}

main().catch((e) => {
  console.error('DECRYPT ERROR:', e?.shortMessage || e?.message || e);
  process.exit(1);
});

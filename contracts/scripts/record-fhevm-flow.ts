import fs from 'node:fs';
import path from 'node:path';
import { network } from 'hardhat';
import { keccak256, toBytes } from 'viem';

const USDC = (dollars: number) => BigInt(Math.round(dollars * 1_000_000));
const fmt = (units: bigint) => Number(units) / 1_000_000;

async function main() {
  const { viem, fhevm } = await network.create();
  const publicClient = await viem.getPublicClient();
  const [owner, agent, meridian, clearsky, pulsegrid, harborline, auditor] = await viem.getWalletClients();

  const token = await viem.deployContract('MockConfidentialUSDC');
  const vault = await viem.deployContract('QuotaSealVault', [token.address, agent.account.address]);

  const txLog: Array<{ step: string; txHash: string; gasUsed: string; blockNumber: string }> = [];
  async function track(step: string, hash: `0x${string}`) {
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    txLog.push({
      step,
      txHash: hash,
      gasUsed: receipt.gasUsed.toString(),
      blockNumber: receipt.blockNumber.toString(),
    });
    return receipt;
  }

  await track('Fund Vault ($2,500 cUSDC)', await token.write.mintClear([vault.address, USDC(2500)], { account: owner.account }));

  const encBudget = await fhevm.helpers.encryptUint64({
    value: USDC(1200),
    contractAddress: vault.address,
    userAddress: owner.account.address,
  });
  await track(
    'Set Encrypted Monthly Budget ($1,200)',
    await vault.write.setMonthlyBudget([encBudget.externalEuint64, encBudget.inputProof], { account: owner.account })
  );

  const vendors = [
    {
      wallet: meridian,
      id: 'meridian',
      name: 'Meridian SEC Filings API',
      category: 'US Equities & 10-K/10-Q',
      city: 'New York, NY',
      capUsd: 400,
    },
    {
      wallet: clearsky,
      id: 'clearsky',
      name: 'ClearSky US Freight Telemetry',
      category: 'US Supply Chain & Weather',
      city: 'Chicago, IL',
      capUsd: 550,
    },
    {
      wallet: pulsegrid,
      id: 'pulsegrid',
      name: 'PulseGrid US Retail Foot-Traffic',
      category: 'US Consumer Analytics',
      city: 'Austin, TX',
      capUsd: 450,
    },
    {
      wallet: harborline,
      id: 'harborline',
      name: 'HarborLine US Port Dwell Feed',
      category: 'US Maritime & Customs',
      city: 'Long Beach, CA',
      capUsd: 350,
    },
  ];

  for (const v of vendors) {
    const encCap = await fhevm.helpers.encryptUint64({
      value: USDC(v.capUsd),
      contractAddress: vault.address,
      userAddress: owner.account.address,
    });
    await track(
      `Configure ${v.name} (Encrypted Cap $${v.capUsd})`,
      await vault.write.configureProvider(
        [v.wallet.account.address, v.name, v.category, true, encCap.externalEuint64, encCap.inputProof],
        { account: owner.account }
      )
    );
  }

  // Execute 5 autonomous US research agent purchases (3 settled, 1 over-vendor-cap silent-zero, 1 over-monthly-budget silent-zero)
  const plannedPurchases = [
    {
      vendor: vendors[0],
      amountUsd: 260,
      memoTag: 'SEC-10K-RETAIL-Q4',
      invoiceRef: 'US-MERIDIAN-2026-1041',
      rationale: 'Pull Q4 2026 SEC 10-K filings for top 12 US retail chains to benchmark inventory turns.',
      expectedReason: 'Settled within monthly budget and Meridian vendor cap.',
    },
    {
      vendor: vendors[1],
      amountUsd: 480,
      memoTag: 'US-FREIGHT-CORRIDOR',
      invoiceRef: 'US-CLEARSKY-2026-8820',
      rationale: 'Acquire I-80 and I-10 Midwest-to-West-Coast truckload spot rates and winter weather delays.',
      expectedReason: 'Settled within monthly budget and ClearSky vendor cap.',
    },
    {
      vendor: vendors[0],
      amountUsd: 220,
      memoTag: 'SEC-8K-MNA-ALERT',
      invoiceRef: 'US-MERIDIAN-2026-1049',
      rationale: 'Attempt deep-dive SEC 8-K M&A feed ($220) — exceeds Meridian remaining $140 cap.',
      expectedReason: 'Blocked (Silent Zero): $220 exceeds Meridian remaining $140 vendor cap, even though monthly budget has $460 left.',
    },
    {
      vendor: vendors[2],
      amountUsd: 310,
      memoTag: 'US-MALL-FOOTFALL',
      invoiceRef: 'US-PULSEGRID-2026-3315',
      rationale: 'Purchase December US metro shopping-center foot-traffic panel across 25 US MSAs.',
      expectedReason: 'Settled within remaining $460 monthly budget and PulseGrid $450 cap.',
    },
    {
      vendor: vendors[3],
      amountUsd: 250,
      memoTag: 'LA-LB-PORT-DWELL',
      invoiceRef: 'US-HARBORLINE-2026-5502',
      rationale: 'Attempt Port of Los Angeles / Long Beach container dwell feed ($250) — exceeds remaining $150 monthly budget.',
      expectedReason: 'Blocked (Silent Zero): $250 exceeds remaining $150 monthly budget, even though HarborLine has $350 cap.',
    },
  ];

  const payments: any[] = [];
  for (let i = 0; i < plannedPurchases.length; i++) {
    const p = plannedPurchases[i];
    const encAmt = await fhevm.helpers.encryptUint64({
      value: USDC(p.amountUsd),
      contractAddress: vault.address,
      userAddress: agent.account.address,
    });
    const memoHash = keccak256(toBytes(p.invoiceRef));
    const txHash = await vault.write.executeConfidentialPayment(
      [p.vendor.wallet.account.address, encAmt.externalEuint64, encAmt.inputProof, p.memoTag, memoHash],
      { account: agent.account }
    );
    const receipt = await track(`Agent Payment #${i} -> ${p.vendor.name}`, txHash);

    const [reqH, settledH, paidH, remBudgetH, remCapH] =
      await vault.read.getPaymentEncryptedHandles([BigInt(i)], { account: owner.account });

    const requestedUsd = fmt(
      await fhevm.helpers.decryptUint64({ euint64: reqH, contractAddress: vault.address, userAddress: owner.account.address })
    );
    const settledUsd = fmt(
      await fhevm.helpers.decryptUint64({ euint64: settledH, contractAddress: vault.address, userAddress: owner.account.address })
    );
    const paid = await fhevm.helpers.decryptBool({
      ebool: paidH,
      contractAddress: vault.address,
      userAddress: owner.account.address,
    });
    const remainingBudgetUsd = fmt(
      await fhevm.helpers.decryptUint64({ euint64: remBudgetH, contractAddress: vault.address, userAddress: owner.account.address })
    );
    const remainingVendorCapUsd = fmt(
      await fhevm.helpers.decryptUint64({ euint64: remCapH, contractAddress: vault.address, userAddress: owner.account.address })
    );

    payments.push({
      id: i,
      cycle: 1,
      vendorId: p.vendor.id,
      vendorName: p.vendor.name,
      vendorAddress: p.vendor.wallet.account.address,
      memoTag: p.memoTag,
      invoiceRef: p.invoiceRef,
      memoHash,
      rationale: p.rationale,
      outcomeExplanation: p.expectedReason,
      txHash,
      blockNumber: receipt.blockNumber.toString(),
      gasUsed: receipt.gasUsed.toString(),
      handles: {
        requestedAmount: reqH,
        settledAmount: settledH,
        paid: paidH,
        remainingBudgetAfter: remBudgetH,
        remainingProviderCapAfter: remCapH,
      },
      decrypted: {
        requestedUsd,
        settledUsd,
        paid,
        remainingBudgetUsd,
        remainingVendorCapUsd,
      },
    });
  }

  // Grant 24-hour time-limited auditor access
  const grantTx = await vault.write.grantAuditorAccess([auditor.account.address, 86400n], { account: owner.account });
  await track('Grant 24h Auditor Access', grantTx);
  const auditorExpiresAt = await vault.read.auditorExpiresAt();

  const [budgetH, spentH] = await vault.read.getEncryptedBudgetHandles({ account: owner.account });
  const monthlyBudgetUsd = fmt(
    await fhevm.helpers.decryptUint64({ euint64: budgetH, contractAddress: vault.address, userAddress: owner.account.address })
  );
  const monthlySpentUsd = fmt(
    await fhevm.helpers.decryptUint64({ euint64: spentH, contractAddress: vault.address, userAddress: owner.account.address })
  );

  const vendorSummaries = [];
  for (const v of vendors) {
    const [capH, vSpentH] = await vault.read.getProviderEncryptedHandles([v.wallet.account.address], { account: owner.account });
    const balH = await token.read.confidentialBalanceOf([v.wallet.account.address]);
    vendorSummaries.push({
      id: v.id,
      name: v.name,
      category: v.category,
      city: v.city,
      address: v.wallet.account.address,
      capHandle: capH,
      spentHandle: vSpentH,
      balanceHandle: balH,
      capUsd: fmt(await fhevm.helpers.decryptUint64({ euint64: capH, contractAddress: vault.address, userAddress: owner.account.address })),
      spentUsd: fmt(await fhevm.helpers.decryptUint64({ euint64: vSpentH, contractAddress: vault.address, userAddress: owner.account.address })),
      tokenBalanceUsd: fmt(await fhevm.helpers.decryptUint64({ euint64: balH, contractAddress: token.address, userAddress: v.wallet.account.address })),
    });
  }

  const output = {
    source: 'Hardhat 3 + @fhevm/hardhat-plugin-v3 v0.14 (Local FHEVM Mock Coprocessor, chainId 31337)',
    recordedAt: new Date().toISOString(),
    bscTestnetAddresses: {
      chainId: 97,
      cUSDCMock: '0xbD875FBC6048461f703691793049Da082CeF9e78',
      underlyingUSDCMock: '0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC',
      wrappersRegistry: '0x84c5B9669b1BA109D31096c64AFEF1473Ac4Db43',
      aclHost: '0x9Adac873Ae2f737AF011f0778305Cff0B220ac36',
      fhevmExecutor: '0x24f6bBCd97E2FE90E43cb9C32B89A9828d8Ece08',
      kmsVerifier: '0x1F7CAD0c05fDED5F988683AdfDB4F242b310cdcB',
      deployerReadyAddress: '0xaeba65Adc3338B3F338c12Acb12b83edBB64663a',
    },
    localSession: {
      chainId: 31337,
      mockTokenAddress: token.address,
      vaultAddress: vault.address,
      ownerAddress: owner.account.address,
      agentAddress: agent.account.address,
      auditorAddress: auditor.account.address,
      auditorExpiresAt: auditorExpiresAt.toString(),
      budgetHandle: budgetH,
      spentHandle: spentH,
      monthlyBudgetUsd,
      monthlySpentUsd,
      remainingBudgetUsd: monthlyBudgetUsd - monthlySpentUsd,
    },
    vendors: vendorSummaries,
    payments,
    txLog,
  };

  const dest = path.resolve(import.meta.dirname, '../../web/src/data/recordedFhevmSession.json');
  fs.writeFileSync(dest, JSON.stringify(output, null, 2) + '\n');

  // Also export ABI for the web frontend
  const art = JSON.parse(
    fs.readFileSync(path.resolve(import.meta.dirname, '../artifacts/contracts/QuotaSealVault.sol/QuotaSealVault.json'), 'utf8')
  );
  fs.writeFileSync(
    path.resolve(import.meta.dirname, '../../web/src/data/QuotaSealVaultAbi.json'),
    JSON.stringify(art.abi, null, 2) + '\n'
  );

  console.log('Recorded real FHEVM session:', {
    payments: payments.length,
    settled: payments.filter((x) => x.decrypted.paid).length,
    silentZeroBlocked: payments.filter((x) => !x.decrypted.paid).length,
    monthlySpentUsd,
    remainingBudgetUsd: monthlyBudgetUsd - monthlySpentUsd,
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

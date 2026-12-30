import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { network } from 'hardhat';
import { keccak256, toBytes } from 'viem';

const USDC = (dollars: number) => BigInt(Math.round(dollars * 1_000_000));

describe('QuotaSealVault (Zama FHEVM v0.14)', () => {
  async function deployFixture() {
    const { viem, fhevm, provider } = await network.create();
    const [owner, agent, vendorMeridian, vendorClearSky, vendorPulseGrid, auditor, stranger] =
      await viem.getWalletClients();

    const token = await viem.deployContract('MockConfidentialUSDC');
    const vault = await viem.deployContract('QuotaSealVault', [
      token.address,
      agent.account.address,
    ]);

    // Fund vault with $2,000 cUSDCMock (6 decimals)
    await token.write.mintClear([vault.address, USDC(2000)], { account: owner.account });

    // Owner sets encrypted monthly budget = $1,000
    const encBudget = await fhevm.helpers.encryptUint64({
      value: USDC(1000),
      contractAddress: vault.address,
      userAddress: owner.account.address,
    });
    await vault.write.setMonthlyBudget([encBudget.externalEuint64, encBudget.inputProof], {
      account: owner.account,
    });

    // Configure US data vendors with encrypted per-vendor monthly caps
    const meridianCap = await fhevm.helpers.encryptUint64({
      value: USDC(400),
      contractAddress: vault.address,
      userAddress: owner.account.address,
    });
    await vault.write.configureProvider(
      [
        vendorMeridian.account.address,
        'Meridian SEC Filings API',
        'US Equities & 10-K Data',
        true,
        meridianCap.externalEuint64,
        meridianCap.inputProof,
      ],
      { account: owner.account }
    );

    const clearSkyCap = await fhevm.helpers.encryptUint64({
      value: USDC(700),
      contractAddress: vault.address,
      userAddress: owner.account.address,
    });
    await vault.write.configureProvider(
      [
        vendorClearSky.account.address,
        'ClearSky US Freight Telemetry',
        'US Supply Chain & Weather',
        true,
        clearSkyCap.externalEuint64,
        clearSkyCap.inputProof,
      ],
      { account: owner.account }
    );

    const pulseGridCap = await fhevm.helpers.encryptUint64({
      value: USDC(500),
      contractAddress: vault.address,
      userAddress: owner.account.address,
    });
    await vault.write.configureProvider(
      [
        vendorPulseGrid.account.address,
        'PulseGrid US Retail Foot-Traffic',
        'US Consumer Analytics',
        true,
        pulseGridCap.externalEuint64,
        pulseGridCap.inputProof,
      ],
      { account: owner.account }
    );

    return {
      viem,
      fhevm,
      provider,
      token,
      vault,
      owner,
      agent,
      vendorMeridian,
      vendorClearSky,
      vendorPulseGrid,
      auditor,
      stranger,
    };
  }

  it('enforces encrypted monthly budget and settles valid agent payments', async () => {
    const { fhevm, token, vault, owner, agent, vendorMeridian } = await deployFixture();

    const encPay = await fhevm.helpers.encryptUint64({
      value: USDC(250),
      contractAddress: vault.address,
      userAddress: agent.account.address,
    });
    await vault.write.executeConfidentialPayment(
      [
        vendorMeridian.account.address,
        encPay.externalEuint64,
        encPay.inputProof,
        'SEC-10K-BATCH',
        keccak256(toBytes('invoice-meridian-001')),
      ],
      { account: agent.account }
    );

    assert.equal(await vault.read.getPaymentCount(), 1n);

    // Owner decrypts full payment record
    const [reqH, settledH, paidH, remBudgetH, remCapH] =
      await vault.read.getPaymentEncryptedHandles([0n], { account: owner.account });

    assert.equal(
      await fhevm.helpers.decryptUint64({ euint64: reqH, contractAddress: vault.address, userAddress: owner.account.address }),
      USDC(250)
    );
    assert.equal(
      await fhevm.helpers.decryptUint64({ euint64: settledH, contractAddress: vault.address, userAddress: owner.account.address }),
      USDC(250)
    );
    assert.equal(
      await fhevm.helpers.decryptBool({ ebool: paidH, contractAddress: vault.address, userAddress: owner.account.address }),
      true
    );
    assert.equal(
      await fhevm.helpers.decryptUint64({ euint64: remBudgetH, contractAddress: vault.address, userAddress: owner.account.address }),
      USDC(750)
    );
    assert.equal(
      await fhevm.helpers.decryptUint64({ euint64: remCapH, contractAddress: vault.address, userAddress: owner.account.address }),
      USDC(150)
    );

    // Vendor balance on ERC-7984 token actually increased by $250
    const vendorBalH = await token.read.confidentialBalanceOf([vendorMeridian.account.address]);
    assert.equal(
      await fhevm.helpers.decryptUint64({
        euint64: vendorBalH,
        contractAddress: token.address,
        userAddress: vendorMeridian.account.address,
      }),
      USDC(250)
    );
  });

  it('handles over-vendor-cap payments with silent-zero transfer and paid=false', async () => {
    const { fhevm, token, vault, owner, agent, vendorMeridian } = await deployFixture();

    // First valid payment: $250 (remaining Meridian cap = $150, remaining monthly budget = $750)
    const p1 = await fhevm.helpers.encryptUint64({
      value: USDC(250),
      contractAddress: vault.address,
      userAddress: agent.account.address,
    });
    await vault.write.executeConfidentialPayment(
      [vendorMeridian.account.address, p1.externalEuint64, p1.inputProof, 'SEC-10K-1', keccak256(toBytes('inv-1'))],
      { account: agent.account }
    );

    // Second payment: $200 exceeds Meridian's remaining $150 cap (even though monthly budget has $750 left)
    const p2 = await fhevm.helpers.encryptUint64({
      value: USDC(200),
      contractAddress: vault.address,
      userAddress: agent.account.address,
    });
    await vault.write.executeConfidentialPayment(
      [vendorMeridian.account.address, p2.externalEuint64, p2.inputProof, 'SEC-10K-OVERCAP', keccak256(toBytes('inv-2'))],
      { account: agent.account }
    );

    const [reqH, settledH, paidH, remBudgetH, remCapH] =
      await vault.read.getPaymentEncryptedHandles([1n], { account: owner.account });

    assert.equal(
      await fhevm.helpers.decryptUint64({ euint64: reqH, contractAddress: vault.address, userAddress: owner.account.address }),
      USDC(200)
    );
    assert.equal(
      await fhevm.helpers.decryptUint64({ euint64: settledH, contractAddress: vault.address, userAddress: owner.account.address }),
      0n
    );
    assert.equal(
      await fhevm.helpers.decryptBool({ ebool: paidH, contractAddress: vault.address, userAddress: owner.account.address }),
      false
    );
    assert.equal(
      await fhevm.helpers.decryptUint64({ euint64: remBudgetH, contractAddress: vault.address, userAddress: owner.account.address }),
      USDC(750)
    );
    assert.equal(
      await fhevm.helpers.decryptUint64({ euint64: remCapH, contractAddress: vault.address, userAddress: owner.account.address }),
      USDC(150)
    );

    // Vendor balance stayed at $250 (silent zero!)
    const vendorBalH = await token.read.confidentialBalanceOf([vendorMeridian.account.address]);
    assert.equal(
      await fhevm.helpers.decryptUint64({
        euint64: vendorBalH,
        contractAddress: token.address,
        userAddress: vendorMeridian.account.address,
      }),
      USDC(250)
    );
  });

  it('handles over-monthly-budget payments with silent-zero transfer and paid=false', async () => {
    const { fhevm, vault, owner, agent, vendorClearSky, vendorPulseGrid } = await deployFixture();

    // Spend $650 with ClearSky (cap $700, monthly budget remaining = $350)
    const p1 = await fhevm.helpers.encryptUint64({
      value: USDC(650),
      contractAddress: vault.address,
      userAddress: agent.account.address,
    });
    await vault.write.executeConfidentialPayment(
      [vendorClearSky.account.address, p1.externalEuint64, p1.inputProof, 'FREIGHT-US-Q4', keccak256(toBytes('inv-cs-1'))],
      { account: agent.account }
    );

    // Try $400 with PulseGrid (within PulseGrid's $500 cap, but exceeds $350 remaining monthly budget!)
    const p2 = await fhevm.helpers.encryptUint64({
      value: USDC(400),
      contractAddress: vault.address,
      userAddress: agent.account.address,
    });
    await vault.write.executeConfidentialPayment(
      [vendorPulseGrid.account.address, p2.externalEuint64, p2.inputProof, 'RETAIL-OVERBUDGET', keccak256(toBytes('inv-pg-1'))],
      { account: agent.account }
    );

    const [, settledH, paidH, remBudgetH] =
      await vault.read.getPaymentEncryptedHandles([1n], { account: owner.account });

    assert.equal(
      await fhevm.helpers.decryptUint64({ euint64: settledH, contractAddress: vault.address, userAddress: owner.account.address }),
      0n
    );
    assert.equal(
      await fhevm.helpers.decryptBool({ ebool: paidH, contractAddress: vault.address, userAddress: owner.account.address }),
      false
    );
    assert.equal(
      await fhevm.helpers.decryptUint64({ euint64: remBudgetH, contractAddress: vault.address, userAddress: owner.account.address }),
      USDC(350)
    );
  });

  it('enforces strict role-scoped ACL isolation between owner, agent, providers, and strangers', async () => {
    const { fhevm, vault, owner, agent, vendorMeridian, vendorClearSky, stranger } = await deployFixture();

    const p1 = await fhevm.helpers.encryptUint64({
      value: USDC(180),
      contractAddress: vault.address,
      userAddress: agent.account.address,
    });
    await vault.write.executeConfidentialPayment(
      [vendorMeridian.account.address, p1.externalEuint64, p1.inputProof, 'SEC-FILING', keccak256(toBytes('inv-acl'))],
      { account: agent.account }
    );

    // Meridian (the paid provider) can read and decrypt ONLY its own settledAmount and paid flag
    const [mReqH, mSettledH, mPaidH, mRemB, mRemC] =
      await vault.read.getPaymentEncryptedHandles([0n], { account: vendorMeridian.account });
    assert.equal(mReqH, '0x0000000000000000000000000000000000000000000000000000000000000000');
    assert.equal(mRemB, '0x0000000000000000000000000000000000000000000000000000000000000000');
    assert.equal(mRemC, '0x0000000000000000000000000000000000000000000000000000000000000000');
    assert.equal(
      await fhevm.helpers.decryptUint64({
        euint64: mSettledH,
        contractAddress: vault.address,
        userAddress: vendorMeridian.account.address,
      }),
      USDC(180)
    );
    assert.equal(
      await fhevm.helpers.decryptBool({
        ebool: mPaidH,
        contractAddress: vault.address,
        userAddress: vendorMeridian.account.address,
      }),
      true
    );

    // ClearSky (another provider) CANNOT read Meridian's payment
    await assert.rejects(
      () => vault.read.getPaymentEncryptedHandles([0n], { account: vendorClearSky.account }),
      /UnauthorizedRole/
    );

    // Agent can decrypt its own payment outcome, but CANNOT read treasury budget handles
    const [, aSettledH, aPaidH] = await vault.read.getPaymentEncryptedHandles([0n], { account: agent.account });
    assert.equal(
      await fhevm.helpers.decryptUint64({ euint64: aSettledH, contractAddress: vault.address, userAddress: agent.account.address }),
      USDC(180)
    );
    assert.equal(
      await fhevm.helpers.decryptBool({ ebool: aPaidH, contractAddress: vault.address, userAddress: agent.account.address }),
      true
    );
    await assert.rejects(
      () => vault.read.getEncryptedBudgetHandles({ account: agent.account }),
      /UnauthorizedRole/
    );

    // Stranger cannot read anything encrypted and cannot execute payments
    await assert.rejects(
      () => vault.read.getEncryptedBudgetHandles({ account: stranger.account }),
      /UnauthorizedRole/
    );
    await assert.rejects(
      () => vault.read.getPaymentEncryptedHandles([0n], { account: stranger.account }),
      /UnauthorizedRole/
    );

    // Even if a provider tries to decrypt the owner's budget handle directly via KMS, FHEVM ACL rejects it
    const [budgetH] = await vault.read.getEncryptedBudgetHandles({ account: owner.account });
    await assert.rejects(
      () =>
        fhevm.helpers.decryptUint64({
          euint64: budgetH,
          contractAddress: vault.address,
          userAddress: vendorMeridian.account.address,
        })
    );
  });

  it('supports time-limited auditor grants, expiry enforcement, and new cycle rollover', async () => {
    const { fhevm, provider, vault, owner, agent, vendorMeridian, auditor } = await deployFixture();

    const p1 = await fhevm.helpers.encryptUint64({
      value: USDC(120),
      contractAddress: vault.address,
      userAddress: agent.account.address,
    });
    await vault.write.executeConfidentialPayment(
      [vendorMeridian.account.address, p1.externalEuint64, p1.inputProof, 'AUDIT-PRE', keccak256(toBytes('inv-aud-1'))],
      { account: agent.account }
    );

    // Before grant: auditor is blocked
    await assert.rejects(
      () => vault.read.getEncryptedBudgetHandles({ account: auditor.account }),
      /UnauthorizedRole/
    );

    // Owner grants 1-hour auditor window
    await vault.write.grantAuditorAccess([auditor.account.address, 3600n], { account: owner.account });
    assert.equal(await vault.read.isAuditorActive(), true);

    // Auditor can decrypt budget, spent, and historical payment
    const [bH, sH] = await vault.read.getEncryptedBudgetHandles({ account: auditor.account });
    assert.equal(
      await fhevm.helpers.decryptUint64({ euint64: bH, contractAddress: vault.address, userAddress: auditor.account.address }),
      USDC(1000)
    );
    assert.equal(
      await fhevm.helpers.decryptUint64({ euint64: sH, contractAddress: vault.address, userAddress: auditor.account.address }),
      USDC(120)
    );

    const [, pSettledH, pPaidH] = await vault.read.getPaymentEncryptedHandles([0n], { account: auditor.account });
    assert.equal(
      await fhevm.helpers.decryptUint64({ euint64: pSettledH, contractAddress: vault.address, userAddress: auditor.account.address }),
      USDC(120)
    );
    assert.equal(
      await fhevm.helpers.decryptBool({ ebool: pPaidH, contractAddress: vault.address, userAddress: auditor.account.address }),
      true
    );

    // Advance chain time by 2 hours so the auditor window expires
    await provider.request({ method: 'evm_increaseTime', params: [7200] });
    await provider.request({ method: 'evm_mine', params: [] });

    assert.equal(await vault.read.isAuditorActive(), false);
    await assert.rejects(
      () => vault.read.getEncryptedBudgetHandles({ account: auditor.account }),
      /AuditorAccessExpired/
    );
    await assert.rejects(
      () => vault.read.getPaymentEncryptedHandles([0n], { account: auditor.account }),
      /AuditorAccessExpired/
    );

    // Start new cycle with fresh encrypted budget ($1,500) -> expired auditor has zero ACL on new cycle handles
    const newBudget = await fhevm.helpers.encryptUint64({
      value: USDC(1500),
      contractAddress: vault.address,
      userAddress: owner.account.address,
    });
    await vault.write.startNewCycle([newBudget.externalEuint64, newBudget.inputProof], { account: owner.account });
    assert.equal(await vault.read.currentCycle(), 2n);

    const [newBudgetH, newSpentH] = await vault.read.getEncryptedBudgetHandles({ account: owner.account });
    assert.equal(
      await fhevm.helpers.decryptUint64({ euint64: newBudgetH, contractAddress: vault.address, userAddress: owner.account.address }),
      USDC(1500)
    );
    assert.equal(
      await fhevm.helpers.decryptUint64({ euint64: newSpentH, contractAddress: vault.address, userAddress: owner.account.address }),
      0n
    );

    // Expired auditor cannot decrypt the new cycle's budget handle even directly via KMS
    await assert.rejects(
      () =>
        fhevm.helpers.decryptUint64({
          euint64: newBudgetH,
          contractAddress: vault.address,
          userAddress: auditor.account.address,
        })
    );
  });

  it('detects vault cUSDC insolvency silent-zero transfers accurately', async () => {
    const { viem, fhevm } = await network.create();
    const [owner, agent, vendorMeridian] = await viem.getWalletClients();

    const token = await viem.deployContract('MockConfidentialUSDC');
    const vault = await viem.deployContract('QuotaSealVault', [token.address, agent.account.address]);

    // Fund vault with ONLY $50 cUSDC, even though encrypted budget is $500
    await token.write.mintClear([vault.address, USDC(50)], { account: owner.account });

    const encBudget = await fhevm.helpers.encryptUint64({
      value: USDC(500),
      contractAddress: vault.address,
      userAddress: owner.account.address,
    });
    await vault.write.setMonthlyBudget([encBudget.externalEuint64, encBudget.inputProof], { account: owner.account });

    const encCap = await fhevm.helpers.encryptUint64({
      value: USDC(500),
      contractAddress: vault.address,
      userAddress: owner.account.address,
    });
    await vault.write.configureProvider(
      [vendorMeridian.account.address, 'Meridian SEC Filings API', 'US Equities', true, encCap.externalEuint64, encCap.inputProof],
      { account: owner.account }
    );

    // Request $100 -> policy allows it, but vault only holds $50 so ERC-7984 silently transfers 0!
    const encPay = await fhevm.helpers.encryptUint64({
      value: USDC(100),
      contractAddress: vault.address,
      userAddress: agent.account.address,
    });
    await vault.write.executeConfidentialPayment(
      [vendorMeridian.account.address, encPay.externalEuint64, encPay.inputProof, 'INSOLVENT-TEST', keccak256(toBytes('inv-insolv'))],
      { account: agent.account }
    );

    const [, settledH, paidH] = await vault.read.getPaymentEncryptedHandles([0n], { account: owner.account });
    assert.equal(
      await fhevm.helpers.decryptUint64({ euint64: settledH, contractAddress: vault.address, userAddress: owner.account.address }),
      0n
    );
    assert.equal(
      await fhevm.helpers.decryptBool({ ebool: paidH, contractAddress: vault.address, userAddress: owner.account.address }),
      false
    );
  });
});

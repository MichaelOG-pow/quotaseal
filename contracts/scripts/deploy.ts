import fs from 'node:fs';
import path from 'node:path';
import { network } from 'hardhat';

// Official Zama Protocol BSC Testnet (chain 97) cUSDCMock address
// Source: https://docs.zama.org/protocol/addresses/testnet/apps
const BSC_TESTNET_CUSDC_MOCK = '0xbD875FBC6048461f703691793049Da082CeF9e78' as const;

async function main() {
  const { viem } = await network.create();
  const [deployer] = await viem.getWalletClients();
  const publicClient = await viem.getPublicClient();
  const chainId = await publicClient.getChainId();
  const balance = await publicClient.getBalance({ address: deployer.account.address });

  console.log('Deploying QuotaSealVault...');
  console.log('  Chain ID:', chainId);
  console.log('  Deployer:', deployer.account.address);
  console.log('  Balance (wei):', balance.toString());

  if (chainId === 97 && balance === 0n) {
    throw new Error(
      `Deployer ${deployer.account.address} has 0 tBNB on BSC Testnet (chain 97). Fund with ~0.05 tBNB and retry.`
    );
  }

  let tokenAddress: `0x${string}` = BSC_TESTNET_CUSDC_MOCK;
  if (chainId === 31337) {
    const mockToken = await viem.deployContract('MockConfidentialUSDC');
    tokenAddress = mockToken.address;
    console.log('  Local MockConfidentialUSDC:', tokenAddress);
  }

  const agentAddress = (process.env.AGENT_ADDRESS as `0x${string}` | undefined) ?? deployer.account.address;
  const vault = await viem.deployContract('QuotaSealVault', [tokenAddress, agentAddress]);

  console.log('  QuotaSealVault:', vault.address);

  const outPath = path.resolve(import.meta.dirname, `../deployments-chain-${chainId}.json`);
  fs.writeFileSync(
    outPath,
    JSON.stringify(
      {
        chainId,
        deployedAt: new Date().toISOString(),
        deployer: deployer.account.address,
        agent: agentAddress,
        cUSDCMock: tokenAddress,
        quotaSealVault: vault.address,
      },
      null,
      2
    ) + '\n'
  );
  console.log('  Saved deployment manifest to:', outPath);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

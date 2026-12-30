import { createPublicClient, createWalletClient, custom, http, type Address } from 'viem';
import { bscTestnet } from 'viem/chains';
import vaultAbi from '../data/QuotaSealVaultAbi.json';

export const BSC_TESTNET_CHAIN_ID = 97;
export const BSC_TESTNET_CUSDC_MOCK = '0xbD875FBC6048461f703691793049Da082CeF9e78' as Address;

export interface WalletConnection {
  address: Address;
  chainId: number;
}

export async function connectBscTestnetWallet(): Promise<WalletConnection> {
  const eth = (window as unknown as { ethereum?: { request: (args: { method: string; params?: unknown[] }) => Promise<unknown> } }).ethereum;
  if (!eth) {
    throw new Error('No browser wallet (MetaMask / Rabby) detected. Use Recorded FHEVM Mode or install a wallet.');
  }

  const accounts = (await eth.request({ method: 'eth_requestAccounts' })) as Address[];
  if (!accounts || accounts.length === 0) {
    throw new Error('No wallet account authorized.');
  }

  let chainHex = (await eth.request({ method: 'eth_chainId' })) as string;
  let chainId = Number.parseInt(chainHex, 16);

  if (chainId !== BSC_TESTNET_CHAIN_ID) {
    try {
      await eth.request({
        method: 'wallet_switchEthereumChain',
        params: [{ chainId: '0x61' }],
      });
      chainId = BSC_TESTNET_CHAIN_ID;
    } catch {
      await eth.request({
        method: 'wallet_addEthereumChain',
        params: [
          {
            chainId: '0x61',
            chainName: 'BNB Smart Chain Testnet',
            nativeCurrency: { name: 'tBNB', symbol: 'tBNB', decimals: 18 },
            rpcUrls: ['https://bsc-testnet-rpc.publicnode.com'],
            blockExplorerUrls: ['https://testnet.bscscan.com'],
          },
        ],
      });
      chainId = BSC_TESTNET_CHAIN_ID;
    }
  }

  return { address: accounts[0], chainId };
}

export async function inspectLiveVault(vaultAddress: Address) {
  const publicClient = createPublicClient({
    chain: bscTestnet,
    transport: http('https://bsc-testnet-rpc.publicnode.com'),
  });
  const [owner, agent, currentCycle, paymentCount, providerCount, auditorActive] = await Promise.all([
    publicClient.readContract({ address: vaultAddress, abi: vaultAbi, functionName: 'owner' }),
    publicClient.readContract({ address: vaultAddress, abi: vaultAbi, functionName: 'agent' }),
    publicClient.readContract({ address: vaultAddress, abi: vaultAbi, functionName: 'currentCycle' }),
    publicClient.readContract({ address: vaultAddress, abi: vaultAbi, functionName: 'getPaymentCount' }),
    publicClient.readContract({ address: vaultAddress, abi: vaultAbi, functionName: 'getProviderCount' }),
    publicClient.readContract({ address: vaultAddress, abi: vaultAbi, functionName: 'isAuditorActive' }),
  ]);

  return {
    owner: String(owner),
    agent: String(agent),
    currentCycle: Number(currentCycle),
    paymentCount: Number(paymentCount),
    providerCount: Number(providerCount),
    auditorActive: Boolean(auditorActive),
  };
}

export function getWalletClient(account: Address) {
  const eth = (window as unknown as { ethereum?: Parameters<typeof custom>[0] }).ethereum;
  if (!eth) throw new Error('Wallet provider unavailable');
  return createWalletClient({
    account,
    chain: bscTestnet,
    transport: custom(eth),
  });
}

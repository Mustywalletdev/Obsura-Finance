import type { Page } from '@playwright/test';
import { createPublicClient, createWalletClient, hexToBigInt, http, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { hardhat } from 'viem/chains';

const RPC = 'http://127.0.0.1:8545';
// Hardhat's published development keys. Never use them on a real network.
export const OPERATOR = '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80';
export const TRADER = '0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a';

export const rpc = (method: string, params: unknown[] = []) =>
  fetch(RPC, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });

/** What happens to the wallet's next `finalizeUnwrap`: another account sends it first, or its owner declines it. */
export const race = { finalize: false, decline: false };
const FINALIZE_UNWRAP = '0x5bb67a05';

/** Installs a test wallet as `window.ethereum`. Keys stay in Node. */
async function installWallet(page: Page, key: Hex) {
  const account = privateKeyToAccount(key);
  const wallet = createWalletClient({ account, chain: hardhat, transport: http(RPC) });
  const chain = createPublicClient({ chain: hardhat, transport: http(RPC) });
  const handle = async (method: string, params: unknown[]): Promise<unknown> => {
    switch (method) {
      case 'eth_accounts':
      case 'eth_requestAccounts':
        return [account.address];
      case 'eth_chainId':
        return '0x7a69';
      case 'wallet_requestPermissions':
        return [{ parentCapability: 'eth_accounts', caveats: [{ type: 'restrictReturnedAccounts', value: [account.address] }] }];
      case 'wallet_revokePermissions':
      case 'wallet_switchEthereumChain':
        return null;
      case 'eth_sendTransaction': {
        const tx = params[0] as { to: Hex; data: Hex; value?: Hex };
        if (race.decline && tx.data.startsWith(FINALIZE_UNWRAP)) {
          race.decline = false;
          throw new Error('User rejected the request.');
        }
        if (race.finalize && tx.data.startsWith(FINALIZE_UNWRAP)) {
          race.finalize = false;
          const other = createWalletClient({ account: privateKeyToAccount(OPERATOR), chain: hardhat, transport: http(RPC) });
          await chain.waitForTransactionReceipt({ hash: await other.sendTransaction({ to: tx.to, data: tx.data }) });
        }
        return wallet.sendTransaction({ to: tx.to, data: tx.data, value: tx.value ? hexToBigInt(tx.value) : 0n });
      }
      case 'eth_signTypedData_v4': {
        const typed = JSON.parse(params[1] as string);
        delete typed.types.EIP712Domain;
        return account.signTypedData(typed);
      }
      default:
        return chain.request({ method, params } as never);
    }
  };
  await page.exposeFunction('__wallet', async (json: string) => {
    const { method, params = [] } = JSON.parse(json);
    try {
      return JSON.stringify({ result: (await handle(method, params)) ?? null });
    } catch (error) {
      return JSON.stringify({ error: (error as Error).message });
    }
  });
  await page.addInitScript(() => {
    const send = (window as unknown as { __wallet: (json: string) => Promise<string> }).__wallet;
    Object.assign(window, {
      ethereum: {
        isMetaMask: true,
        on() {},
        removeListener() {},
        async request(request: unknown) {
          const { result, error } = JSON.parse(await send(JSON.stringify(request)));
          if (error) throw new Error(error);
          return result;
        },
      },
    });
  });
}

export async function connect(page: Page, key: Hex) {
  await installWallet(page, key);
  await page.goto('/');
  await page.getByRole('banner').getByRole('button', { name: 'Connect wallet' }).click();
  await page.getByRole('button', { name: /^Wallet 0x/ }).waitFor();
}

/** Follows an in-app link, keeping decrypted values, which a reload would clear. */
export const visit = (page: Page, path: string) =>
  page.evaluate((to) => {
    location.hash = `#/${to}`;
  }, path);

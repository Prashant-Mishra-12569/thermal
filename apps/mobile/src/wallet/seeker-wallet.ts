import type { DappIdentity, SeekerConnect } from '@solana-mobile/seeker-connect-react-native'
import { WalletError, type ThermalWallet, type WalletErrorCode } from './types'

export type SeekerClient = Pick<
  typeof SeekerConnect,
  'configure' | 'connect' | 'disconnect' | 'restore' | 'signIn' | 'signMessages' | 'walletAvailability'
>

const CODES = new Map<unknown, WalletErrorCode>([
  ['cancelled', 'cancelled'],
  ['request-declined', 'cancelled'],
  ['authorization-declined', 'not-authorized'],
  ['no-wallet-found', 'no-wallet'],
  ['session-closed', 'session-closed'],
  ['association-failed', 'no-response'],
])

// Seeker Connect has no code for this, only text. -32601 is JSON-RPC "method not found".
const UNSUPPORTED = /-32601|method not found|not supported|unsupported|no sign-in result/i

export function toWalletError(error: unknown): WalletError {
  if (error instanceof WalletError) return error
  const code = (error as { code?: unknown } | null | undefined)?.code
  const message = error instanceof Error ? error.message : String(error)
  const known = CODES.get(code) ?? (code === 'wallet-error' && UNSUPPORTED.test(message) ? 'unsupported' : 'failed')
  return new WalletError(known, { message, cause: error })
}

/** Seeker Connect as a ThermalWallet. It also reaches Phantom, Solflare and other Android wallets. */
export function createSeekerWallet(
  client: SeekerClient,
  { identity, chain = 'solana:mainnet' }: { identity: DappIdentity; chain?: string },
): ThermalWallet {
  async function run<T>(action: () => Promise<T>): Promise<T> {
    try {
      await client.configure({ chain, identity })
      return await action()
    } catch (error) {
      throw toWalletError(error)
    }
  }

  /** Checks for a wallet first, so our own "install a wallet" screen shows instead of the SDK's error dialog. */
  const open = <T>(action: () => Promise<T>) =>
    run(async () => {
      if ((await client.walletAvailability()) === 'none') throw new WalletError('no-wallet')
      return action()
    })

  return {
    restore: () =>
      run(async () => {
        const saved = await client.restore()
        const account = saved?.chain === chain ? saved.accounts[0] : undefined
        return account ? { address: account.address } : null
      }),
    connect: () =>
      open(async () => {
        const account = (await client.connect()).accounts[0]
        if (!account) throw new WalletError('failed', { message: 'The wallet shared no account' })
        return { address: account.address }
      }),
    signIn: (input) => open(() => client.signIn(input)),
    signMessage: (address, message) =>
      open(async () => {
        const [signed] = await client.signMessages([address], [message])
        if (!signed) throw new WalletError('failed', { message: 'The wallet returned no signed message' })
        return signed
      }),
    disconnect: () => run(() => client.disconnect()),
  }
}

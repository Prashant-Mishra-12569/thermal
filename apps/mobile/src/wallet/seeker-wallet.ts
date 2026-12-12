import type { DappIdentity, SeekerConnect } from '@solana-mobile/seeker-connect-react-native'
import { WalletError, type SigningWallet, type WalletErrorCode } from './types'

export type SeekerClient = Pick<
  typeof SeekerConnect,
  | 'configure'
  | 'connect'
  | 'disconnect'
  | 'restore'
  | 'signIn'
  | 'signMessages'
  | 'signTransactions'
  | 'walletAvailability'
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

/** Seeker Connect as our wallet. It also reaches Phantom, Solflare and other Android wallets. */
export function createSeekerWallet(
  client: SeekerClient,
  { identity, chain = 'solana:mainnet' }: { identity: DappIdentity; chain?: string },
): SigningWallet {
  async function run<T>(action: () => Promise<T>): Promise<T> {
    try {
      await client.configure({ chain, identity })
      return await action()
    } catch (error) {
      throw toWalletError(error)
    }
  }

  // Some wallets refuse to reuse a connection they gave us. After the first refusal, ask to connect every time.
  let refusesSaved = false

  async function savedFor(address: string) {
    const saved = await client.restore()
    if (!saved) return 'none'
    return saved.chain === chain && saved.accounts.some((account) => account.address === address) ? 'match' : 'other'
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
    signTransaction: (address, transaction) =>
      open(async () => {
        const saved = await savedFor(address)
        const reuse = saved === 'match' && !refusesSaved
        if (saved !== 'none' && !reuse) await client.disconnect()

        let failure: WalletError | undefined
        let signed: Uint8Array | undefined
        try {
          // Without a saved connection, the wallet asks to connect and to sign in the same visit.
          signed = (await client.signTransactions([transaction]))[0]
        } catch (error) {
          failure = toWalletError(error)
        }
        if (reuse) {
          if (failure?.code === 'not-authorized') {
            refusesSaved = true
            await client.disconnect()
          }
        } else if ((await savedFor(address)) === 'other') {
          await client.disconnect()
          throw new WalletError('wrong-account')
        } else if (failure?.code === 'not-authorized') {
          // It was a fresh question, so this is the user saying no.
          throw new WalletError('cancelled', { cause: failure })
        }
        if (failure) throw failure
        if (!signed) throw new WalletError('failed', { message: 'The wallet returned no signed transaction' })
        return signed
      }),
    disconnect: () => run(() => client.disconnect()),
  }
}

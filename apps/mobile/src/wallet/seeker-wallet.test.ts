import { SeekerConnectError, type SeekerConnectErrorCode } from '@solana-mobile/seeker-connect-react-native'
import { describe, expect, it, vi } from 'vitest'
import { createSeekerWallet, toWalletError, type SeekerClient } from './seeker-wallet'

const identity = { name: 'Thermal', uri: 'https://thermal-app.pages.dev' }
const authorization = (chain = 'solana:mainnet') => ({
  accounts: [{ address: 'ADDR', publicKey: new Uint8Array(32) }],
  authToken: 't',
  chain,
  capabilities: { supportedTransactionVersions: [], features: [], supportsSignAndSendTransactions: true },
})

function setup() {
  const client = {
    configure: vi.fn<SeekerClient['configure']>(async () => undefined),
    connect: vi.fn<SeekerClient['connect']>(async () => authorization()),
    disconnect: vi.fn<SeekerClient['disconnect']>(async () => undefined),
    restore: vi.fn<SeekerClient['restore']>(async () => null),
    signIn: vi.fn<SeekerClient['signIn']>(),
    signMessages: vi.fn<SeekerClient['signMessages']>(async (_addresses, [message]) => [message!]),
    walletAvailability: vi.fn<SeekerClient['walletAvailability']>(async () => 'other'),
  }
  return { client, wallet: createSeekerWallet(client, { identity }) }
}

describe('createSeekerWallet', () => {
  it('connects on mainnet with our identity', async () => {
    const { client, wallet } = setup()
    expect(await wallet.connect()).toEqual({ address: 'ADDR' })
    expect(client.configure).toHaveBeenCalledWith({ chain: 'solana:mainnet', identity })
  })

  it('restores only a connection for the same chain, without opening a wallet', async () => {
    const { client, wallet } = setup()
    expect(await wallet.restore()).toBeNull()
    client.restore.mockResolvedValue(authorization('solana:devnet'))
    expect(await wallet.restore()).toBeNull()
    client.restore.mockResolvedValue(authorization())
    expect(await wallet.restore()).toEqual({ address: 'ADDR' })
    expect(client.connect).not.toHaveBeenCalled()
  })

  it('reports a missing wallet before trying to open one', async () => {
    const { client, wallet } = setup()
    client.walletAvailability.mockResolvedValue('none')
    await expect(wallet.connect()).rejects.toMatchObject({ name: 'WalletError', code: 'no-wallet' })
    expect(client.connect).not.toHaveBeenCalled()
  })

  it('signs one message with the given address', async () => {
    const { client, wallet } = setup()
    const message = new Uint8Array([1, 2])
    expect(await wallet.signMessage('ADDR', message)).toBe(message)
    expect(client.signMessages).toHaveBeenCalledWith(['ADDR'], [message])
  })
})

describe('toWalletError', () => {
  it.each<[SeekerConnectErrorCode, string, string]>([
    ['cancelled', '', 'cancelled'],
    ['request-declined', 'The wallet declined the request', 'cancelled'],
    ['authorization-declined', '', 'not-authorized'],
    ['no-wallet-found', '', 'no-wallet'],
    ['session-closed', '', 'session-closed'],
    ['association-failed', '', 'no-response'],
    ['wallet-error', 'The wallet reported error -32601: Method not found', 'unsupported'],
    ['wallet-error', 'The wallet returned no sign-in result', 'unsupported'],
    ['wallet-error', 'The wallet reported error -32000: boom', 'failed'],
    ['no-activity', 'No foreground activity', 'failed'],
  ])('%s "%s" becomes %s', (code, message, expected) => {
    expect(toWalletError(new SeekerConnectError(code, message)).code).toBe(expected)
  })

  it('accepts anything thrown', () => {
    for (const value of [null, undefined, 'x', new Error('not supported')]) {
      expect(toWalletError(value).code).toBe('failed')
    }
  })
})

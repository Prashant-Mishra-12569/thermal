import { DappIdentity } from '@solana-mobile/seeker-connect-react-native'
import { createSolanaDevnet, createSolanaMainnet, SolanaCluster } from '@wallet-ui/react-native-kit'

export class AppConfig {
  // uri must be https; it is also the SIWS domain checked by the API
  static identity: DappIdentity = { name: 'Thermal', uri: 'https://thermal-app.pages.dev', icon: 'favicon.ico' }
  // first entry is the default; public RPC only, keyed RPC lives on the API
  static networks: SolanaCluster[] = [
    createSolanaMainnet({ url: 'https://api.mainnet-beta.solana.com' }),
    createSolanaDevnet({ url: 'https://api.devnet.solana.com' }),
  ]
}

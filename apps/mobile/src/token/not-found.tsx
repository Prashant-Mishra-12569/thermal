import { useRouter } from 'expo-router'
import { Button, EmptyState, Screen } from '@/src/components'
import { copy } from '@/src/copy/strings'
import { BackButton } from '@/src/nav/back-button'

export function TokenNotFound() {
  const router = useRouter()
  return (
    <Screen>
      <BackButton />
      <EmptyState body={copy.token.notFoundBody} title={copy.token.notFoundTitle}>
        <Button label={copy.token.backToMap} onPress={() => router.dismissTo('/')} />
      </EmptyState>
    </Screen>
  )
}

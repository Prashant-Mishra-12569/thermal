import { Redirect } from 'expo-router'
import { useApp } from '@/src/state/app-store'

export default function Index() {
  const onboarded = useApp((s) => s.onboarded)
  const hasArea = useApp((s) => s.area !== null)
  if (!onboarded) return <Redirect href="/onboarding" />
  return <Redirect href={hasArea ? '/map' : '/location'} />
}

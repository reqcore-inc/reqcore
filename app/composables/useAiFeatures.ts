/**
 * Client mirror of AI-Free mode — see shared/ai-features.ts.
 *
 *   const { aiFeature, aiFreeMode } = useAiFeatures()
 *   <button v-if="aiFeature('cvExtraction')">Read CV with AI</button>
 *
 * Hiding controls here is for a calm UI only. The server refuses every AI call
 * in AI-Free mode, so a surface that forgets this check still sends nothing.
 *
 * Reads the shared `org-settings` fetch, so it adds no request of its own.
 */
import { AI_FEATURES, isAiFeatureEnabled, type AiFeature } from '~~/shared/ai-features'

export function useAiFeatures() {
  const { settings, updateSettings } = useOrgSettings()

  const aiFreeMode = computed(() => settings.value?.aiFreeMode ?? false)

  function aiFeature(feature: AiFeature): boolean {
    return isAiFeatureEnabled({ aiFreeMode: aiFreeMode.value }, feature)
  }

  async function setAiFreeMode(value: boolean) {
    await updateSettings({ aiFreeMode: value })
  }

  return { aiFreeMode, aiFeature, setAiFreeMode, features: AI_FEATURES }
}

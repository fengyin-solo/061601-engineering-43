import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { gameConfig } from './src/config/gameConfig'
import { validateGameConfig } from './src/utils/configValidator'
import { validateGameState } from './src/utils/runtimeValidator'

function configValidatePlugin() {
  return {
    name: 'config-validate',
    buildStart() {
      const result = validateGameConfig(gameConfig)
      if (!result.passed) {
        const errorLines = result.errors.map(
          e => `  ❌ [${e.rule}] ${e.message} → ${e.location}`
        )
        throw new Error(
          `游戏配置校验失败，构建中止：\n${errorLines.join('\n')}`
        )
      }
      if (result.warnings.length > 0) {
        console.warn('\n⚠️ 游戏配置校验警告：')
        for (const w of result.warnings) {
          console.warn(`  ⚠️ [${w.rule}] ${w.message} → ${w.location}`)
        }
        console.log()
      }

      const freshState = {
        day: 1,
        timeSlot: 'morning',
        actionsRemaining: gameConfig.maxActionsPerDay,
        resources: gameConfig.initialResources,
        characters: gameConfig.characters.map(c => ({
          id: c.id,
          affinity: c.baseAffinity,
          mood: c.baseMood,
          unlocked: c.unlocked && !c.hidden
        })),
        selectedCharacterId: null as string | null,
        flags: [] as string[],
        triggeredEvents: [] as string[],
        collectedCards: [] as string[],
        logs: [] as unknown[],
        history: [] as unknown[],
        darkMode: false
      }

      const runtimeResult = validateGameState(freshState, gameConfig)
      if (!runtimeResult.passed) {
        const errorLines = runtimeResult.errors.map(
          e => `  ❌ [${e.rule}] ${e.message} → ${e.location}`
        )
        throw new Error(
          `初始运行时状态校验失败，构建中止：\n${errorLines.join('\n')}`
        )
      }
    }
  }
}

export default defineConfig({
  plugins: [vue(), configValidatePlugin()],
  server: {
    port: 5173
  }
})

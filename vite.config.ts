import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { gameConfig } from './src/config/gameConfig'
import { validateGameConfig } from './src/utils/configValidator'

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
    }
  }
}

export default defineConfig({
  plugins: [vue(), configValidatePlugin()],
  server: {
    port: 5173
  }
})

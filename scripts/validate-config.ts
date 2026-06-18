import { gameConfig } from '../src/config/gameConfig'
import { validateGameConfig } from '../src/utils/configValidator'

const result = validateGameConfig(gameConfig)

const SEVERITY_ICON = { error: '❌', warn: '⚠️' } as const

function printIssues(title: string, issues: typeof result.errors) {
  if (issues.length === 0) return
  console.log(`\n${'─'.repeat(60)}`)
  console.log(`${title} (${issues.length})`)
  console.log('─'.repeat(60))

  const grouped = new Map<string, typeof issues>()
  for (const issue of issues) {
    const group = grouped.get(issue.rule) || []
    group.push(issue)
    grouped.set(issue.rule, group)
  }

  for (const [rule, group] of grouped) {
    console.log(`\n  [${rule}]`)
    for (const issue of group) {
      const icon = SEVERITY_ICON[issue.severity]
      console.log(`  ${icon} ${issue.message}`)
      console.log(`     📍 ${issue.location}`)
    }
  }
}

console.log('\n🔍 游戏配置回归校验')
console.log('═'.repeat(60))
console.log(`  角色: ${gameConfig.characters.length}  事件: ${gameConfig.events.length}  卡牌: ${gameConfig.cards.length}  礼物: ${gameConfig.gifts.length}`)

printIssues('错误', result.errors)
printIssues('警告', result.warnings)

console.log(`\n${'═'.repeat(60)}`)
console.log(`${result.summary}`)
console.log()

process.exit(result.passed ? 0 : 1)

import { gameConfig } from '../src/config/gameConfig'
import { validateGameConfig } from '../src/utils/configValidator'
import {
  validateSaveLoadRoundtrip,
  validateGameState,
  validateEventChoiceEffects,
  simulateEventTrigger,
  type GameState
} from '../src/utils/runtimeValidator'

interface TestCase {
  name: string
  run: () => { passed: boolean; details: string }
}

function makeFreshState(overrides?: Partial<GameState>): GameState {
  return {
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
    selectedCharacterId: null,
    flags: [],
    triggeredEvents: [],
    collectedCards: [],
    logs: [],
    history: [],
    darkMode: false,
    ...overrides
  }
}

function deepClone<T>(obj: T): T {
  return JSON.parse(JSON.stringify(obj))
}

const testCases: TestCase[] = [

  {
    name: '存档往返：初始状态序列化→反序列化后完全一致',
    run: () => {
      const original = makeFreshState()
      const json = JSON.stringify(original)
      const restored = JSON.parse(json) as GameState
      const issues = validateSaveLoadRoundtrip(original, restored)
      if (issues.length > 0) {
        return { passed: false, details: issues.map(i => i.message).join('; ') }
      }
      return { passed: true, details: '所有字段完全一致' }
    }
  },

  {
    name: '存档往返：中间状态（含已触发事件和已收集卡牌）序列化后完全还原',
    run: () => {
      const state = makeFreshState({
        day: 7,
        timeSlot: 'evening',
        resources: 250,
        triggeredEvents: ['intro_linxiaoyu', 'intro_sufei', 'rainy_day_1'],
        collectedCards: ['linxiaoyu_common_1', 'sufei_common_1', 'linxiaoyu_rare_1'],
        flags: ['met_linxiaoyu', 'met_sufei'],
        characters: gameConfig.characters.map(c => ({
          id: c.id,
          affinity: c.id === 'linxiaoyu' ? 42 : c.id === 'sufei' ? 35 : 0,
          mood: c.id === 'linxiaoyu' ? 80 : c.id === 'sufei' ? 75 : 50,
          unlocked: c.id !== 'yeqing'
        }))
      })
      const json = JSON.stringify(state)
      const restored = JSON.parse(json) as GameState
      const issues = validateSaveLoadRoundtrip(state, restored)
      if (issues.length > 0) {
        return { passed: false, details: issues.map(i => i.message).join('; ') }
      }
      return { passed: true, details: '含3个已触发事件、3张卡牌、2个flag的状态完全还原' }
    }
  },

  {
    name: '运行时状态校验：初始状态应无错误',
    run: () => {
      const state = makeFreshState()
      const result = validateGameState(state, gameConfig)
      if (!result.passed) {
        return { passed: false, details: result.errors.map(e => e.message).join('; ') }
      }
      return { passed: true, details: result.summary }
    }
  },

  {
    name: '好感-卡牌一致性：好感度>=40但缺卡牌应报错',
    run: () => {
      const state = makeFreshState({
        characters: gameConfig.characters.map(c => ({
          id: c.id,
          affinity: c.id === 'linxiaoyu' ? 45 : c.baseAffinity,
          mood: c.baseMood,
          unlocked: c.unlocked && !c.hidden
        })),
        collectedCards: []
      })
      const result = validateGameState(state, gameConfig)
      const affinityMismatch = result.errors.filter(e => e.rule === 'card-affinity-mismatch')
      if (affinityMismatch.length === 0) {
        return { passed: false, details: '预期检测到好感-卡牌不一致，但未检测到' }
      }
      return { passed: true, details: `正确检测到 ${affinityMismatch.length} 个好感-卡牌不一致` }
    }
  },

  {
    name: '好感-卡牌一致性：好感度>=40且卡牌已收集应无错',
    run: () => {
      const state = makeFreshState({
        characters: gameConfig.characters.map(c => ({
          id: c.id,
          affinity: c.id === 'linxiaoyu' ? 45 : c.baseAffinity,
          mood: c.baseMood,
          unlocked: c.unlocked && !c.hidden
        })),
        collectedCards: ['linxiaoyu_rare_1']
      })
      const result = validateGameState(state, gameConfig)
      const affinityMismatch = result.errors.filter(e => e.rule === 'card-affinity-mismatch')
      if (affinityMismatch.length > 0) {
        return { passed: false, details: affinityMismatch.map(e => e.message).join('; ') }
      }
      return { passed: true, details: '好感度与卡牌收集一致，无报错' }
    }
  },

  {
    name: '角色解锁一致性：隐藏角色已解锁但无触发事件应报错',
    run: () => {
      const state = makeFreshState({
        characters: gameConfig.characters.map(c => ({
          id: c.id,
          affinity: c.baseAffinity,
          mood: c.baseMood,
          unlocked: true
        })),
        triggeredEvents: [],
        collectedCards: []
      })
      const result = validateGameState(state, gameConfig)
      const unlockMismatch = result.errors.filter(e => e.rule === 'character-unlock-mismatch')
      if (unlockMismatch.length === 0) {
        return { passed: false, details: '预期检测到角色解锁不一致，但未检测到' }
      }
      return { passed: true, details: `正确检测到隐藏角色解锁不一致` }
    }
  },

  {
    name: '角色解锁一致性：隐藏角色已解锁且对应事件已触发应无错',
    run: () => {
      const state = makeFreshState({
        characters: gameConfig.characters.map(c => ({
          id: c.id,
          affinity: c.baseAffinity,
          mood: c.baseMood,
          unlocked: true
        })),
        triggeredEvents: ['mysterious_girl'],
        collectedCards: ['yeqing_common_1']
      })
      const result = validateGameState(state, gameConfig)
      const unlockMismatch = result.errors.filter(e => e.rule === 'character-unlock-mismatch')
      if (unlockMismatch.length > 0) {
        return { passed: false, details: unlockMismatch.map(e => e.message).join('; ') }
      }
      return { passed: true, details: '隐藏角色解锁与触发事件一致' }
    }
  },

  {
    name: '事件防倒退：已收集卡牌的发放事件不在 triggeredEvents 应报错',
    run: () => {
      const state = makeFreshState({
        triggeredEvents: [],
        collectedCards: ['linxiaoyu_common_1']
      })
      const result = validateGameState(state, gameConfig)
      const retrograde = result.errors.filter(e => e.rule === 'event-retrograde')
      if (retrograde.length === 0) {
        return { passed: false, details: '预期检测到事件防倒退问题，但未检测到' }
      }
      return { passed: true, details: `正确检测到事件防倒退问题` }
    }
  },

  {
    name: '事件防倒退：triggeredEvents 中包含配置不存在的事件ID应报错',
    run: () => {
      const state = makeFreshState({
        triggeredEvents: ['intro_linxiaoyu', 'DELETED_EVENT_XYZ']
      })
      const result = validateGameState(state, gameConfig)
      const retrograde = result.errors.filter(e => e.rule === 'event-retrograde' && e.message.includes('DELETED_EVENT_XYZ'))
      if (retrograde.length === 0) {
        return { passed: false, details: '预期检测到已删除事件ID，但未检测到' }
      }
      return { passed: true, details: '正确检测到配置中不存在的事件ID' }
    }
  },

  {
    name: '卡牌-角色约束：已收集卡牌的角色未解锁应报错',
    run: () => {
      const state = makeFreshState({
        triggeredEvents: ['intro_linxiaoyu'],
        collectedCards: ['linxiaoyu_common_1', 'yeqing_common_1']
      })
      const result = validateGameState(state, gameConfig)
      const bondErrors = result.errors.filter(e => e.rule === 'card-character-bond')
      if (bondErrors.length === 0) {
        return { passed: false, details: '预期检测到卡牌-角色约束问题，但未检测到' }
      }
      return { passed: true, details: '正确检测到已收集卡牌对应的角色未解锁' }
    }
  },

  {
    name: '状态边界：好感度溢出上限应报错',
    run: () => {
      const state = makeFreshState({
        characters: gameConfig.characters.map(c => ({
          id: c.id,
          affinity: c.id === 'linxiaoyu' ? 150 : c.baseAffinity,
          mood: c.baseMood,
          unlocked: c.unlocked && !c.hidden
        }))
      })
      const result = validateGameState(state, gameConfig)
      const boundErrors = result.errors.filter(e => e.rule === 'state-bounds' && e.location.includes('affinity'))
      if (boundErrors.length === 0) {
        return { passed: false, details: '预期检测到好感度越界，但未检测到' }
      }
      return { passed: true, details: '正确检测到好感度超出上限' }
    }
  },

  {
    name: '状态边界：代币为负数应报错',
    run: () => {
      const state = makeFreshState({ resources: -10 })
      const result = validateGameState(state, gameConfig)
      const boundErrors = result.errors.filter(e => e.rule === 'state-bounds' && e.location.includes('resources'))
      if (boundErrors.length === 0) {
        return { passed: false, details: '预期检测到代币为负，但未检测到' }
      }
      return { passed: true, details: '正确检测到代币为负数' }
    }
  },

  {
    name: '事件触发模拟：第1天早晨应触发 intro_linxiaoyu',
    run: () => {
      const state = makeFreshState()
      const triggered = simulateEventTrigger(state, gameConfig)
      if (!triggered) {
        return { passed: false, details: '预期触发事件，但未触发任何事件' }
      }
      if (triggered.eventId !== 'intro_linxiaoyu') {
        return { passed: false, details: `预期触发 intro_linxiaoyu，实际触发 ${triggered.eventId}` }
      }
      return { passed: true, details: `正确触发：${triggered.title} (${triggered.eventId})` }
    }
  },

  {
    name: '事件触发模拟：已触发过的事件不应重复触发',
    run: () => {
      const state = makeFreshState({
        triggeredEvents: ['intro_linxiaoyu']
      })
      const triggered = simulateEventTrigger(state, gameConfig)
      if (triggered && triggered.eventId === 'intro_linxiaoyu') {
        return { passed: false, details: 'intro_linxiaoyu 已触发过但又被触发' }
      }
      if (triggered && triggered.eventId === 'intro_sufei') {
        return { passed: true, details: '正确跳过已触发事件，触发下个优先事件' }
      }
      return { passed: true, details: '无更多事件可触发' }
    }
  },

  {
    name: '事件触发模拟：第7天好感40应触发 mysterious_girl',
    run: () => {
      const state = makeFreshState({
        day: 7,
        characters: gameConfig.characters.map(c => ({
          id: c.id,
          affinity: c.id === 'linxiaoyu' ? 45 : c.id === 'sufei' ? 42 : 0,
          mood: c.baseMood,
          unlocked: c.id !== 'yeqing'
        })),
        triggeredEvents: ['intro_linxiaoyu', 'intro_sufei', 'rainy_day_1', 'cafe_late_night', 'conflict_1']
      })
      const triggered = simulateEventTrigger(state, gameConfig)
      if (!triggered) {
        return { passed: false, details: '预期触发 mysterious_girl，但未触发任何事件' }
      }
      if (triggered.eventId !== 'mysterious_girl') {
        return { passed: false, details: `预期触发 mysterious_girl，实际触发 ${triggered.eventId} (${triggered.title})` }
      }
      return { passed: true, details: `正确触发：${triggered.title}` }
    }
  },

  {
    name: '奖励发放校验：选项效果正确应用后无报错',
    run: () => {
      const stateBefore = makeFreshState({
        characters: gameConfig.characters.map(c => ({
          id: c.id,
          affinity: c.id === 'linxiaoyu' ? 10 : c.baseAffinity,
          mood: c.id === 'linxiaoyu' ? 60 : c.baseMood,
          unlocked: c.unlocked && !c.hidden
        }))
      })
      const stateAfter = deepClone(stateBefore)
      const lxyChar = stateAfter.characters.find(c => c.id === 'linxiaoyu')!
      lxyChar.affinity = Math.max(gameConfig.minAffinity, Math.min(gameConfig.maxAffinity, 10 + 5))
      lxyChar.mood = Math.max(gameConfig.minMood, Math.min(gameConfig.maxMood, 60 + 10))
      stateAfter.collectedCards.push('linxiaoyu_common_1')
      stateAfter.triggeredEvents.push('intro_linxiaoyu')

      const choice = {
        effects: [{ characterId: 'linxiaoyu', affinityChange: 5, moodChange: 10 }],
        addCardId: 'linxiaoyu_common_1' as string | undefined
      }
      const issues = validateEventChoiceEffects(stateBefore, stateAfter, choice, gameConfig)
      if (issues.length > 0) {
        return { passed: false, details: issues.map(i => i.message).join('; ') }
      }
      return { passed: true, details: '奖励发放校验通过' }
    }
  },

  {
    name: '奖励发放校验：好感变化未正确应用应报错',
    run: () => {
      const stateBefore = makeFreshState({
        characters: gameConfig.characters.map(c => ({
          id: c.id,
          affinity: c.id === 'linxiaoyu' ? 10 : c.baseAffinity,
          mood: c.id === 'linxiaoyu' ? 60 : c.baseMood,
          unlocked: c.unlocked && !c.hidden
        }))
      })
      const stateAfter = deepClone(stateBefore)
      const lxyChar = stateAfter.characters.find(c => c.id === 'linxiaoyu')!
      lxyChar.affinity = 10
      lxyChar.mood = 60

      const choice = {
        effects: [{ characterId: 'linxiaoyu', affinityChange: 5, moodChange: 10 }]
      }
      const issues = validateEventChoiceEffects(stateBefore, stateAfter, choice, gameConfig)
      const affinityError = issues.filter(i => i.rule === 'reward-affinity-mismatch')
      const moodError = issues.filter(i => i.rule === 'reward-mood-mismatch')
      if (affinityError.length === 0 || moodError.length === 0) {
        return { passed: false, details: '预期检测到好感和心情变化未应用，但未检测到' }
      }
      return { passed: true, details: '正确检测到好感和心情变化未正确应用' }
    }
  },

  {
    name: '奖励发放校验：卡牌未发放应报错',
    run: () => {
      const stateBefore = makeFreshState()
      const stateAfter = deepClone(stateBefore)

      const choice = {
        effects: [],
        addCardId: 'linxiaoyu_common_1' as string | undefined
      }
      const issues = validateEventChoiceEffects(stateBefore, stateAfter, choice, gameConfig)
      const cardError = issues.filter(i => i.rule === 'reward-card-missing')
      if (cardError.length === 0) {
        return { passed: false, details: '预期检测到卡牌未发放，但未检测到' }
      }
      return { passed: true, details: '正确检测到卡牌未发放' }
    }
  },

  {
    name: '奖励发放校验：角色未解锁应报错',
    run: () => {
      const stateBefore = makeFreshState()
      const stateAfter = deepClone(stateBefore)

      const choice = {
        effects: [],
        unlockCharacterId: 'yeqing' as string | undefined
      }
      const issues = validateEventChoiceEffects(stateBefore, stateAfter, choice, gameConfig)
      const unlockError = issues.filter(i => i.rule === 'reward-unlock-missing')
      if (unlockError.length === 0) {
        return { passed: false, details: '预期检测到角色未解锁，但未检测到' }
      }
      return { passed: true, details: '正确检测到角色未解锁' }
    }
  },

  {
    name: '端到端：从第1天到第7天的完整事件触发链路',
    run: () => {
      const state = makeFreshState()
      const errors: string[] = []

      const t1 = simulateEventTrigger(state, gameConfig)
      if (t1?.eventId !== 'intro_linxiaoyu') errors.push(`第1天早晨应触发 intro_linxiaoyu，实际: ${t1?.eventId}`)
      state.triggeredEvents.push('intro_linxiaoyu')
      state.collectedCards.push('linxiaoyu_common_1')
      state.characters.find(c => c.id === 'linxiaoyu')!.affinity = 15
      state.characters.find(c => c.id === 'linxiaoyu')!.mood = 70

      state.timeSlot = 'afternoon'
      const t2 = simulateEventTrigger(state, gameConfig)
      if (t2?.eventId !== 'intro_sufei') errors.push(`第1天下午应触发 intro_sufei，实际: ${t2?.eventId}`)
      state.triggeredEvents.push('intro_sufei')
      state.collectedCards.push('sufei_common_1')
      state.characters.find(c => c.id === 'sufei')!.affinity = 10
      state.characters.find(c => c.id === 'sufei')!.mood = 80

      state.day = 3
      state.timeSlot = 'evening'
      state.characters.find(c => c.id === 'linxiaoyu')!.affinity = 25
      const t3 = simulateEventTrigger(state, gameConfig)
      if (t3?.eventId !== 'rainy_day_1') errors.push(`第3天傍晚应触发 rainy_day_1，实际: ${t3?.eventId}`)
      state.triggeredEvents.push('rainy_day_1')

      state.day = 7
      state.timeSlot = 'morning'
      state.characters.find(c => c.id === 'linxiaoyu')!.affinity = 42
      state.characters.find(c => c.id === 'sufei')!.affinity = 40
      state.collectedCards.push('linxiaoyu_rare_1', 'sufei_rare_1')
      const t4 = simulateEventTrigger(state, gameConfig)
      if (t4?.eventId !== 'mysterious_girl') errors.push(`第7天应触发 mysterious_girl，实际: ${t4?.eventId}`)

      state.triggeredEvents.push('mysterious_girl')
      state.collectedCards.push('yeqing_common_1')
      state.characters.find(c => c.id === 'yeqing')!.unlocked = true
      state.characters.find(c => c.id === 'yeqing')!.affinity = 5

      const validationResult = validateGameState(state, gameConfig)
      if (!validationResult.passed) {
        errors.push(`最终状态校验失败: ${validationResult.errors.map(e => e.message).join('; ')}`)
      }

      if (errors.length > 0) {
        return { passed: false, details: errors.join(' | ') }
      }
      return { passed: true, details: '1→7天完整事件链路校验通过，最终状态无异常' }
    }
  },

  {
    name: '端到端：好感度累积触发卡牌发放的完整链路',
    run: () => {
      const state = makeFreshState({
        triggeredEvents: ['intro_linxiaoyu'],
        collectedCards: ['linxiaoyu_common_1']
      })

      const lxy = state.characters.find(c => c.id === 'linxiaoyu')!
      lxy.affinity = 42
      state.collectedCards.push('linxiaoyu_rare_1')

      lxy.affinity = 73
      state.collectedCards.push('linxiaoyu_epic_1')

      lxy.affinity = 100
      state.collectedCards.push('linxiaoyu_legendary_1')

      const result = validateGameState(state, gameConfig)
      const affinityMismatch = result.errors.filter(e => e.rule === 'card-affinity-mismatch')
      if (affinityMismatch.length > 0) {
        return { passed: false, details: affinityMismatch.map(e => e.message).join('; ') }
      }

      const expectedCards = ['linxiaoyu_common_1', 'linxiaoyu_rare_1', 'linxiaoyu_epic_1', 'linxiaoyu_legendary_1']
      const missing = expectedCards.filter(id => !state.collectedCards.includes(id))
      if (missing.length > 0) {
        return { passed: false, details: `缺少预期卡牌: ${missing.join(', ')}` }
      }

      return { passed: true, details: '好感度40→70→100累积卡牌发放链路完整' }
    }
  },

  {
    name: '存档加载后事件触发：已触发once事件不会重复触发',
    run: () => {
      const savedState = makeFreshState({
        day: 3,
        timeSlot: 'evening',
        triggeredEvents: ['intro_linxiaoyu', 'intro_sufei'],
        collectedCards: ['linxiaoyu_common_1', 'sufei_common_1'],
        characters: gameConfig.characters.map(c => ({
          id: c.id,
          affinity: c.id === 'linxiaoyu' ? 25 : c.id === 'sufei' ? 10 : 0,
          mood: c.baseMood,
          unlocked: c.id !== 'yeqing'
        }))
      })

      const json = JSON.stringify(savedState)
      const loadedState = JSON.parse(json) as GameState

      const roundtripIssues = validateSaveLoadRoundtrip(savedState, loadedState)
      if (roundtripIssues.length > 0) {
        return { passed: false, details: `存档往返失败: ${roundtripIssues.map(i => i.message).join('; ')}` }
      }

      const stateResult = validateGameState(loadedState, gameConfig)
      if (!stateResult.passed) {
        return { passed: false, details: `加载后状态校验失败: ${stateResult.errors.map(e => e.message).join('; ')}` }
      }

      const triggered = simulateEventTrigger(loadedState, gameConfig)
      if (triggered && (triggered.eventId === 'intro_linxiaoyu' || triggered.eventId === 'intro_sufei')) {
        return { passed: false, details: `已触发的once事件 ${triggered.eventId} 被重复触发` }
      }

      return { passed: true, details: '存档加载后已触发once事件不会重复触发' }
    }
  },

  {
    name: '配置变更后：旧存档引用已删除事件ID被正确检测',
    run: () => {
      const state = makeFreshState({
        triggeredEvents: ['intro_linxiaoyu', 'old_removed_event'],
        collectedCards: ['linxiaoyu_common_1']
      })

      const result = validateGameState(state, gameConfig)
      const staleEventErrors = result.errors.filter(e =>
        e.rule === 'event-retrograde' && e.message.includes('old_removed_event')
      )
      if (staleEventErrors.length === 0) {
        return { passed: false, details: '预期检测到已删除事件ID，但未检测到' }
      }
      return { passed: true, details: '正确检测到旧存档中引用的已删除事件ID' }
    }
  },

  {
    name: '配置变更后：旧存档引用已删除卡牌ID被正确检测',
    run: () => {
      const state = makeFreshState({
        collectedCards: ['linxiaoyu_common_1', 'deleted_card_xyz'],
        triggeredEvents: ['intro_linxiaoyu']
      })

      const result = validateGameState(state, gameConfig)
      const staleCardErrors = result.errors.filter(e =>
        e.rule === 'card-character-bond' && e.message.includes('deleted_card_xyz')
      )
      if (staleCardErrors.length === 0) {
        return { passed: false, details: '预期检测到已删除卡牌ID，但未检测到' }
      }
      return { passed: true, details: '正确检测到旧存档中引用的已删除卡牌ID' }
    }
  }
]

console.log('\n🧪 运行时回归测试套件')
console.log('═'.repeat(70))

let passed = 0
let failed = 0

for (const tc of testCases) {
  const result = tc.run()
  const icon = result.passed ? '✅' : '❌'
  const label = result.passed ? 'PASS' : 'FAIL'
  console.log(`\n  ${icon} [${label}] ${tc.name}`)
  console.log(`     ${result.details}`)

  if (result.passed) {
    passed++
  } else {
    failed++
  }
}

console.log(`\n${'═'.repeat(70)}`)
console.log(`  结果：${passed} 通过，${failed} 失败，共 ${testCases.length} 个用例`)

const configResult = validateGameConfig(gameConfig)
console.log(`\n  静态配置校验：${configResult.summary}`)

console.log()

process.exit(failed > 0 ? 1 : 0)

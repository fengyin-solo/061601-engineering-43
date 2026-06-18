import type { GameConfig } from '../types/game'
import type { Severity, ValidationIssue, ValidationResult } from './configValidator'
import { validateGameConfig } from './configValidator'

export interface GameState {
  day: number
  timeSlot: string
  actionsRemaining: number
  resources: number
  characters: { id: string; affinity: number; mood: number; unlocked: boolean }[]
  selectedCharacterId: string | null
  flags: string[]
  triggeredEvents: string[]
  collectedCards: string[]
  logs: { id: number; day: number; time: string; type: string; message: string; characterId?: string; timestamp: number }[]
  history: unknown[]
  darkMode: boolean
}

const CARD_AFFINITY_THRESHOLDS = [40, 70, 100]

function issue(
  rule: string,
  severity: Severity,
  message: string,
  location: string
): ValidationIssue {
  return { rule, severity, message, location }
}

export function validateSaveLoadRoundtrip(
  original: GameState,
  restored: GameState
): ValidationIssue[] {
  const issues: ValidationIssue[] = []

  const fields: (keyof GameState)[] = [
    'day', 'timeSlot', 'actionsRemaining', 'resources',
    'selectedCharacterId', 'darkMode'
  ]

  for (const field of fields) {
    if (original[field] !== restored[field]) {
      issues.push(issue(
        'save-load-roundtrip',
        'error',
        `存档往返后字段 ${field} 不一致：原始=${JSON.stringify(original[field])}，恢复=${JSON.stringify(restored[field])}`,
        `state.${field}`
      ))
    }
  }

  if (original.flags.length !== restored.flags.length ||
      !original.flags.every((f, i) => f === restored.flags[i])) {
    issues.push(issue(
      'save-load-roundtrip',
      'error',
      `存档往返后 flags 不一致`,
      'state.flags'
    ))
  }

  if (original.triggeredEvents.length !== restored.triggeredEvents.length ||
      !original.triggeredEvents.every((e, i) => e === restored.triggeredEvents[i])) {
    issues.push(issue(
      'save-load-roundtrip',
      'error',
      `存档往返后 triggeredEvents 不一致`,
      'state.triggeredEvents'
    ))
  }

  if (original.collectedCards.length !== restored.collectedCards.length ||
      !original.collectedCards.every((c, i) => c === restored.collectedCards[i])) {
    issues.push(issue(
      'save-load-roundtrip',
      'error',
      `存档往返后 collectedCards 不一致`,
      'state.collectedCards'
    ))
  }

  if (original.characters.length !== restored.characters.length) {
    issues.push(issue(
      'save-load-roundtrip',
      'error',
      `存档往返后角色数量不一致：原始=${original.characters.length}，恢复=${restored.characters.length}`,
      'state.characters'
    ))
  } else {
    for (let i = 0; i < original.characters.length; i++) {
      const oc = original.characters[i]
      const rc = restored.characters[i]
      if (oc.id !== rc.id || oc.affinity !== rc.affinity || oc.mood !== rc.mood || oc.unlocked !== rc.unlocked) {
        issues.push(issue(
          'save-load-roundtrip',
          'error',
          `存档往返后角色 ${oc.id} 状态不一致：affinity(${oc.affinity}→${rc.affinity}) mood(${oc.mood}→${rc.mood}) unlocked(${oc.unlocked}→${rc.unlocked})`,
          `state.characters[${oc.id}]`
        ))
      }
    }
  }

  return issues
}

export function validateGameState(
  state: GameState,
  config: GameConfig
): ValidationResult {
  const issues: ValidationIssue[] = []

  validateStateBounds(state, config, issues)
  validateCardAffinityConsistency(state, config, issues)
  validateCharacterUnlockConsistency(state, config, issues)
  validateEventNoRetrograde(state, config, issues)
  validateCollectedCardCharacterBond(state, config, issues)
  validateTriggeredEventIntegrity(state, config, issues)

  const errors = issues.filter(i => i.severity === 'error')
  const warnings = issues.filter(i => i.severity === 'warn')
  const passed = errors.length === 0

  const summary = passed
    ? `✅ 运行时状态校验通过（${warnings.length} 条警告）`
    : `❌ 运行时状态校验失败：${errors.length} 个错误，${warnings.length} 条警告`

  return { passed, errors, warnings, summary }
}

function validateStateBounds(
  state: GameState,
  config: GameConfig,
  issues: ValidationIssue[]
) {
  if (state.day < 1) {
    issues.push(issue('state-bounds', 'error', `天数 ${state.day} 无效，必须 >= 1`, 'state.day'))
  }

  if (!config.timeSlots.includes(state.timeSlot as any)) {
    issues.push(issue('state-bounds', 'error', `时段 ${state.timeSlot} 不在合法时段列表中`, 'state.timeSlot'))
  }

  if (state.actionsRemaining < 0 || state.actionsRemaining > config.maxActionsPerDay) {
    issues.push(issue('state-bounds', 'error', `行动力 ${state.actionsRemaining} 超出范围 [0, ${config.maxActionsPerDay}]`, 'state.actionsRemaining'))
  }

  if (state.resources < 0) {
    issues.push(issue('state-bounds', 'error', `代币 ${state.resources} 为负数`, 'state.resources'))
  }

  for (const char of state.characters) {
    if (char.affinity < config.minAffinity || char.affinity > config.maxAffinity) {
      issues.push(issue(
        'state-bounds',
        'error',
        `角色 ${char.id} 好感度 ${char.affinity} 超出范围 [${config.minAffinity}, ${config.maxAffinity}]`,
        `state.characters[${char.id}].affinity`
      ))
    }

    if (char.mood < config.minMood || char.mood > config.maxMood) {
      issues.push(issue(
        'state-bounds',
        'error',
        `角色 ${char.id} 心情 ${char.mood} 超出范围 [${config.minMood}, ${config.maxMood}]`,
        `state.characters[${char.id}].mood`
      ))
    }
  }
}

function validateCardAffinityConsistency(
  state: GameState,
  config: GameConfig,
  issues: ValidationIssue[]
) {
  for (const char of state.characters) {
    if (!char.unlocked) continue

    for (const threshold of CARD_AFFINITY_THRESHOLDS) {
      const cardKey = `${char.id}_affinity_${threshold}`
      const card = config.cards.find(c => c.unlockCondition === cardKey)
      if (!card) continue

      if (char.affinity >= threshold && !state.collectedCards.includes(card.id)) {
        issues.push(issue(
          'card-affinity-mismatch',
          'error',
          `角色 ${char.id} 好感度 ${char.affinity} >= ${threshold}，但卡牌「${card.name}」未在已收集列表中（可能因存档加载遗漏）`,
          `state.characters[${char.id}] → card[${card.id}]`
        ))
      }
    }
  }
}

function validateCharacterUnlockConsistency(
  state: GameState,
  config: GameConfig,
  issues: ValidationIssue[]
) {
  for (const charConfig of config.characters) {
    const charState = state.characters.find(c => c.id === charConfig.id)
    if (!charState) continue

    if (charConfig.hidden && charState.unlocked) {
      const unlockEventIds = config.events
        .filter(e => e.choices.some(c => c.unlockCharacterId === charConfig.id))
        .map(e => e.id)

      const unlockChoiceMade = unlockEventIds.some(eid => state.triggeredEvents.includes(eid))

      if (!unlockChoiceMade) {
        issues.push(issue(
          'character-unlock-mismatch',
          'error',
          `隐藏角色 ${charConfig.id} 已解锁但对应的解锁事件（${unlockEventIds.join(', ') || '无'}）不在 triggeredEvents 中，状态不一致`,
          `state.characters[${charConfig.id}]`
        ))
      }
    }

    if (charConfig.hidden && !charConfig.unlocked && charState.unlocked) {
      issues.push(issue(
        'character-unlock-mismatch',
        'warn',
        `角色 ${charConfig.id} 配置中 unlocked=false 但运行时状态为 unlocked=true`,
        `state.characters[${charConfig.id}]`
      ))
    }
  }
}

function validateEventNoRetrograde(
  state: GameState,
  config: GameConfig,
  issues: ValidationIssue[]
) {
  for (const eventId of state.triggeredEvents) {
    const eventConfig = config.events.find(e => e.id === eventId)
    if (!eventConfig) {
      issues.push(issue(
        'event-retrograde',
        'error',
        `triggeredEvents 中包含配置里不存在的事件 ID: ${eventId}（可能是配置被修改后 ID 变更，导致该事件可被重新触发）`,
        `state.triggeredEvents[${eventId}]`
      ))
      continue
    }

    if (eventConfig.once) {
      // Once events in triggeredEvents are fine - they're properly tracked
    } else {
      // Non-once events could be re-triggered even if in triggeredEvents
      // This is expected behavior, but worth noting
    }
  }

  const onceEventIds = new Set(
    config.events.filter(e => e.once).map(e => e.id)
  )

  for (const cardId of state.collectedCards) {
    const grantingEvents = config.events.filter(e =>
      e.choices.some(c => c.addCardId === cardId)
    )

    for (const ge of grantingEvents) {
      if (ge.once && !state.triggeredEvents.includes(ge.id)) {
        issues.push(issue(
          'event-retrograde',
          'error',
          `已收集卡牌 ${cardId} 的发放事件 ${ge.id} 不在 triggeredEvents 中，该 once 事件可被重复触发并重复发放`,
          `state.collectedCards[${cardId}] → event[${ge.id}]`
        ))
      }
    }
  }
}

function validateCollectedCardCharacterBond(
  state: GameState,
  config: GameConfig,
  issues: ValidationIssue[]
) {
  for (const cardId of state.collectedCards) {
    const cardConfig = config.cards.find(c => c.id === cardId)
    if (!cardConfig) {
      issues.push(issue(
        'card-character-bond',
        'error',
        `已收集卡牌 ${cardId} 在配置中不存在（可能是配置被修改后 ID 变更）`,
        `state.collectedCards[${cardId}]`
      ))
      continue
    }

    const charState = state.characters.find(c => c.id === cardConfig.characterId)
    if (charState && !charState.unlocked) {
      issues.push(issue(
        'card-character-bond',
        'error',
        `已收集卡牌「${cardConfig.name}」对应的角色 ${cardConfig.characterId} 未解锁，状态矛盾`,
        `state.collectedCards[${cardId}] → characters[${cardConfig.characterId}]`
      ))
    }
  }
}

function validateTriggeredEventIntegrity(
  state: GameState,
  config: GameConfig,
  issues: ValidationIssue[]
) {
  for (const eventId of state.triggeredEvents) {
    const eventConfig = config.events.find(e => e.id === eventId)
    if (!eventConfig) continue

    if (eventConfig.once && eventConfig.choices.some(c => c.unlockCharacterId)) {
      const unlockChoice = eventConfig.choices.find(c => c.unlockCharacterId)!
      const targetChar = state.characters.find(c => c.id === unlockChoice.unlockCharacterId)

      if (targetChar && !targetChar.unlocked && state.triggeredEvents.includes(eventId)) {
        const hasUnlockChoiceMade = true
        if (hasUnlockChoiceMade) {
          // The event was triggered but the unlock choice might not have been picked
          // This is a soft inconsistency - event was shown but maybe a different choice was picked
        }
      }
    }

    for (const choice of eventConfig.choices) {
      if (choice.addCardId && state.triggeredEvents.includes(eventId) && !state.collectedCards.includes(choice.addCardId)) {
        // Event was triggered, but not all choices necessarily add cards
        // Only flag if the card-adding choice was the one selected
        // We can't definitively know which choice was picked from triggeredEvents alone
        // But if it's the only choice that adds a card, it's worth a warning
        const cardAddingChoices = eventConfig.choices.filter(c => c.addCardId)
        if (cardAddingChoices.length === 1 && eventConfig.choices.length > 1) {
          // Only a soft warning - player might have chosen differently
        }
      }
    }
  }

  for (const charConfig of config.characters) {
    if (!charConfig.hidden) continue
    const charState = state.characters.find(c => c.id === charConfig.id)
    if (!charState || !charState.unlocked) continue

    const introCards = config.cards.filter(c =>
      c.characterId === charConfig.id &&
      state.collectedCards.includes(c.id) &&
      config.events.some(e =>
        e.choices.some(ch => ch.addCardId === c.id && ch.unlockCharacterId === charConfig.id)
      )
    )

    if (introCards.length === 0) {
      const unlockEvents = config.events.filter(e =>
        e.choices.some(c => c.unlockCharacterId === charConfig.id && c.addCardId)
      )
      if (unlockEvents.length > 0) {
        issues.push(issue(
          'event-reward-missing',
          'warn',
          `隐藏角色 ${charConfig.id} 已解锁，但解锁事件附带的卡牌未在 collectedCards 中`,
          `state.characters[${charConfig.id}]`
        ))
      }
    }
  }
}

export function validateEventChoiceEffects(
  stateBefore: GameState,
  stateAfter: GameState,
  choice: { effects: { characterId: string; affinityChange?: number; moodChange?: number }[]; resourceChange?: number; unlockCharacterId?: string; addCardId?: string },
  config: GameConfig
): ValidationIssue[] {
  const issues: ValidationIssue[] = []

  for (const effect of choice.effects) {
    const charBefore = stateBefore.characters.find(c => c.id === effect.characterId)
    const charAfter = stateAfter.characters.find(c => c.id === effect.characterId)
    if (!charBefore || !charAfter) continue

    if (effect.affinityChange !== undefined) {
      const expected = Math.max(
        config.minAffinity,
        Math.min(config.maxAffinity, charBefore.affinity + effect.affinityChange)
      )
      if (charAfter.affinity !== expected) {
        issues.push(issue(
          'reward-affinity-mismatch',
          'error',
          `选项效果声明好感变化 ${effect.affinityChange}，预期结果 ${expected}，实际 ${charAfter.affinity}`,
          `choice.effects[${effect.characterId}].affinity`
        ))
      }
    }

    if (effect.moodChange !== undefined) {
      const expected = Math.max(
        config.minMood,
        Math.min(config.maxMood, charBefore.mood + effect.moodChange)
      )
      if (charAfter.mood !== expected) {
        issues.push(issue(
          'reward-mood-mismatch',
          'error',
          `选项效果声明心情变化 ${effect.moodChange}，预期结果 ${expected}，实际 ${charAfter.mood}`,
          `choice.effects[${effect.characterId}].mood`
        ))
      }
    }
  }

  if (choice.resourceChange !== undefined) {
    const expected = Math.max(0, stateBefore.resources + choice.resourceChange)
    if (stateAfter.resources !== expected) {
      issues.push(issue(
        'reward-resource-mismatch',
        'error',
        `选项效果声明代币变化 ${choice.resourceChange}，预期结果 ${expected}，实际 ${stateAfter.resources}`,
        'choice.resourceChange'
      ))
    }
  }

  if (choice.unlockCharacterId) {
    const char = stateAfter.characters.find(c => c.id === choice.unlockCharacterId)
    if (char && !char.unlocked) {
      issues.push(issue(
        'reward-unlock-missing',
        'error',
        `选项声明解锁角色 ${choice.unlockCharacterId}，但该角色仍为锁定状态`,
        `choice.unlockCharacterId`
      ))
    }
  }

  if (choice.addCardId) {
    if (!stateAfter.collectedCards.includes(choice.addCardId)) {
      issues.push(issue(
        'reward-card-missing',
        'error',
        `选项声明发放卡牌 ${choice.addCardId}，但该卡牌未出现在 collectedCards 中`,
        `choice.addCardId`
      ))
    }
  }

  return issues
}

export function simulateEventTrigger(
  state: GameState,
  config: GameConfig
): { eventId: string; title: string } | null {
  const availableEvents = config.events.filter(event => {
    if (event.once && state.triggeredEvents.includes(event.id)) return false

    const cond = event.triggerCondition

    if (cond.minDay !== undefined && state.day < cond.minDay) return false
    if (cond.maxDay !== undefined && state.day > cond.maxDay) return false
    if (cond.timeOfDay !== undefined && state.timeSlot !== cond.timeOfDay) return false

    if (cond.characterId) {
      const charState = state.characters.find(c => c.id === cond.characterId)
      if (!charState || !charState.unlocked) return false
      if (cond.minAffinity !== undefined && charState.affinity < cond.minAffinity) return false
      if (cond.maxAffinity !== undefined && charState.affinity > cond.maxAffinity) return false
    }

    if (cond.requiredFlags) {
      if (!cond.requiredFlags.every(f => state.flags.includes(f))) return false
    }

    return true
  })

  if (availableEvents.length === 0) return null

  availableEvents.sort((a, b) => b.priority - a.priority)
  const topEvent = availableEvents[0]
  return { eventId: topEvent.id, title: topEvent.title }
}

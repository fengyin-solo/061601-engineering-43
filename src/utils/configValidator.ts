import type { GameConfig } from '../types/game'

export type Severity = 'error' | 'warn'

export interface ValidationIssue {
  rule: string
  severity: Severity
  message: string
  location: string
}

export interface ValidationResult {
  passed: boolean
  errors: ValidationIssue[]
  warnings: ValidationIssue[]
  summary: string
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

export function validateGameConfig(config: GameConfig): ValidationResult {
  const issues: ValidationIssue[] = []

  const characterIds = new Set(config.characters.map(c => c.id))
  const giftIds = new Set(config.gifts.map(g => g.id))
  const cardIds = new Set(config.cards.map(c => c.id))
  const eventIds = new Set(config.events.map(e => e.id))
  const cardUnlockConditions = new Set(config.cards.map(c => c.unlockCondition))

  validateEventCardRefs(config, cardIds, issues)
  validateEventCharacterRefs(config, characterIds, issues)
  validateEventChainRefs(config, eventIds, issues)
  validateEventCharacterUnlockRefs(config, characterIds, issues)
  validateCardCharacterRefs(config, characterIds, issues)
  validateCardReachability(config, issues)
  validateCharacterGiftRefs(config, giftIds, issues)
  validateCharacterUnlockConsistency(config, eventIds, issues)
  validateBalanceBounds(config, issues)
  validateEventTriggerFeasibility(config, characterIds, issues)
  validateDuplicateIds(config, issues)

  const errors = issues.filter(i => i.severity === 'error')
  const warnings = issues.filter(i => i.severity === 'warn')
  const passed = errors.length === 0

  const summary = passed
    ? `✅ 校验通过（${warnings.length} 条警告）`
    : `❌ 校验失败：${errors.length} 个错误，${warnings.length} 条警告`

  return { passed, errors, warnings, summary }
}

function validateEventCardRefs(
  config: GameConfig,
  cardIds: Set<string>,
  issues: ValidationIssue[]
) {
  for (const event of config.events) {
    for (const choice of event.choices) {
      if (choice.addCardId && !cardIds.has(choice.addCardId)) {
        issues.push(issue(
          'event-card-ref',
          'error',
          `选项「${choice.text}」引用了不存在的卡牌 ID: ${choice.addCardId}`,
          `event[${event.id}].choice[${choice.id}]`
        ))
      }
    }
  }
}

function validateEventCharacterRefs(
  config: GameConfig,
  characterIds: Set<string>,
  issues: ValidationIssue[]
) {
  for (const event of config.events) {
    if (event.characterId && !characterIds.has(event.characterId)) {
      issues.push(issue(
        'event-character-ref',
        'error',
          `事件引用了不存在的角色 ID: ${event.characterId}`,
        `event[${event.id}]`
      ))
    }

    const cond = event.triggerCondition
    if (cond.characterId && !characterIds.has(cond.characterId)) {
      issues.push(issue(
        'event-character-ref',
        'error',
        `触发条件引用了不存在的角色 ID: ${cond.characterId}`,
        `event[${event.id}].triggerCondition`
      ))
    }

    for (const choice of event.choices) {
      for (const effect of choice.effects) {
        if (!characterIds.has(effect.characterId)) {
          issues.push(issue(
            'event-character-ref',
            'error',
            `选项「${choice.text}」的 effect 引用了不存在的角色 ID: ${effect.characterId}`,
            `event[${event.id}].choice[${choice.id}]`
          ))
        }
      }
    }
  }
}

function validateEventChainRefs(
  config: GameConfig,
  eventIds: Set<string>,
  issues: ValidationIssue[]
) {
  for (const event of config.events) {
    for (const choice of event.choices) {
      if (choice.nextEventId && !eventIds.has(choice.nextEventId)) {
        issues.push(issue(
          'event-chain-ref',
          'error',
          `选项「${choice.text}」引用了不存在的后续事件 ID: ${choice.nextEventId}`,
          `event[${event.id}].choice[${choice.id}]`
        ))
      }
    }

    if (event.once) {
      const incomingChains = config.events.filter(e =>
        e.choices.some(c => c.nextEventId === event.id)
      )
      if (incomingChains.length > 0 && event.triggerCondition.minDay !== undefined) {
        const chainSources = incomingChains.map(e => e.id).join(', ')
        issues.push(issue(
          'event-chain-once',
          'warn',
          `一次性事件被事件链引用，若前置事件触发时 day < ${event.triggerCondition.minDay}，该事件将永久无法触发（来源: ${chainSources}）`,
          `event[${event.id}]`
        ))
      }
    }
  }
}

function validateEventCharacterUnlockRefs(
  config: GameConfig,
  characterIds: Set<string>,
  issues: ValidationIssue[]
) {
  for (const event of config.events) {
    for (const choice of event.choices) {
      if (choice.unlockCharacterId && !characterIds.has(choice.unlockCharacterId)) {
        issues.push(issue(
          'event-unlock-ref',
          'error',
          `选项「${choice.text}」尝试解锁不存在的角色 ID: ${choice.unlockCharacterId}`,
          `event[${event.id}].choice[${choice.id}]`
        ))
      }

      if (choice.unlockCharacterId) {
        const charConfig = config.characters.find(c => c.id === choice.unlockCharacterId)
        if (charConfig && !charConfig.hidden) {
          issues.push(issue(
            'event-unlock-visible',
            'warn',
            `选项「${choice.text}」解锁的角色 ${charConfig.name} 未标记为 hidden，可能已被默认解锁`,
            `event[${event.id}].choice[${choice.id}]`
          ))
        }
      }
    }
  }
}

function validateCardCharacterRefs(
  config: GameConfig,
  characterIds: Set<string>,
  issues: ValidationIssue[]
) {
  for (const card of config.cards) {
    if (!characterIds.has(card.characterId)) {
      issues.push(issue(
        'card-character-ref',
        'error',
        `卡牌「${card.name}」引用了不存在的角色 ID: ${card.characterId}`,
        `card[${card.id}]`
      ))
    }
  }
}

function validateCardReachability(
  config: GameConfig,
  issues: ValidationIssue[]
) {
  const cardsFromEvents = new Set<string>()
  const cardsFromAffinity = new Set<string>()

  for (const event of config.events) {
    for (const choice of event.choices) {
      if (choice.addCardId) {
        cardsFromEvents.add(choice.addCardId)
      }
    }
  }

  for (const char of config.characters) {
    for (const threshold of CARD_AFFINITY_THRESHOLDS) {
      const conditionKey = `${char.id}_affinity_${threshold}`
      const card = config.cards.find(c => c.unlockCondition === conditionKey)
      if (card) {
        cardsFromAffinity.add(card.id)
      }
    }
  }

  for (const card of config.cards) {
    const fromEvent = cardsFromEvents.has(card.id)
    const fromAffinity = cardsFromAffinity.has(card.id)

    if (!fromEvent && !fromAffinity) {
      const conditionKey = card.unlockCondition
      const matchesAffinityPattern = /^.+_affinity_\d+$/.test(conditionKey)

      if (matchesAffinityPattern) {
        const parts = conditionKey.match(/^(.+)_affinity_(\d+)$/)
        if (parts) {
          const [, charId, thresholdStr] = parts
          const threshold = parseInt(thresholdStr, 10)
          const charExists = config.characters.some(c => c.id === charId)

          if (!charExists) {
            issues.push(issue(
              'card-unreachable',
              'error',
              `卡牌「${card.name}」的解锁条件 ${conditionKey} 引用了不存在的角色`,
              `card[${card.id}]`
            ))
          } else if (!CARD_AFFINITY_THRESHOLDS.includes(threshold)) {
            issues.push(issue(
              'card-unreachable',
              'warn',
              `卡牌「${card.name}」的解锁阈值 ${threshold} 不在 gameStore 检查的阈值列表 ${CARD_AFFINITY_THRESHOLDS.join(', ')} 中，该卡牌永远不会被自动解锁`,
              `card[${card.id}]`
            ))
          }
        }
      } else if (!cardsFromEvents.has(card.id)) {
        issues.push(issue(
          'card-unreachable',
          'error',
          `卡牌「${card.name}」无法被获取：没有任何事件选项的 addCardId 指向它，且解锁条件 ${conditionKey} 不是标准好感度阈值格式`,
          `card[${card.id}]`
        ))
      }
    }
  }
}

function validateCharacterGiftRefs(
  config: GameConfig,
  giftIds: Set<string>,
  issues: ValidationIssue[]
) {
  for (const char of config.characters) {
    for (const giftId of char.favoriteGifts) {
      if (!giftIds.has(giftId)) {
        issues.push(issue(
          'character-gift-ref',
          'error',
          `角色「${char.name}」的 favoriteGifts 引用了不存在的礼物 ID: ${giftId}`,
          `character[${char.id}]`
        ))
      }
    }

    for (const giftId of char.dislikedGifts) {
      if (!giftIds.has(giftId)) {
        issues.push(issue(
          'character-gift-ref',
          'error',
          `角色「${char.name}」的 dislikedGifts 引用了不存在的礼物 ID: ${giftId}`,
          `character[${char.id}]`
        ))
      }
    }

    const overlap = char.favoriteGifts.filter(g => char.dislikedGifts.includes(g))
    if (overlap.length > 0) {
      issues.push(issue(
        'character-gift-conflict',
        'warn',
        `角色「${char.name}」的 favoriteGifts 和 dislikedGifts 有重叠: ${overlap.join(', ')}`,
        `character[${char.id}]`
      ))
    }
  }
}

function validateCharacterUnlockConsistency(
  config: GameConfig,
  eventIds: Set<string>,
  issues: ValidationIssue[]
) {
  for (const char of config.characters) {
    if (char.hidden && char.unlockCondition) {
      const unlockEvents = config.events.filter(e =>
        e.choices.some(c => c.unlockCharacterId === char.id)
      )

      if (unlockEvents.length === 0) {
        issues.push(issue(
          'character-unreachable',
          'error',
          `隐藏角色「${char.name}」没有对应的事件选项来解锁它（unlockCondition: ${char.unlockCondition}）`,
          `character[${char.id}]`
        ))
      }
    }

    if (!char.hidden && !char.unlocked) {
      issues.push(issue(
        'character-state-inconsistent',
        'warn',
        `角色「${char.name}」非隐藏但 unlocked=false，游戏中将不可见`,
        `character[${char.id}]`
      ))
    }
  }
}

function validateBalanceBounds(
  config: GameConfig,
  issues: ValidationIssue[]
) {
  for (const event of config.events) {
    for (const choice of event.choices) {
      for (const effect of choice.effects) {
        const charConfig = config.characters.find(c => c.id === effect.characterId)

        if (effect.affinityChange !== undefined) {
          if (charConfig) {
            const potentialMax = charConfig.baseAffinity + effect.affinityChange
            if (potentialMax > config.maxAffinity) {
              issues.push(issue(
                'balance-overflow',
                'warn',
                `选项「${choice.text}」的好感变化 ${effect.affinityChange} 可能导致角色 ${charConfig.name} 好感溢出上限 ${config.maxAffinity}`,
                `event[${event.id}].choice[${choice.id}]`
              ))
            }
            if (potentialMax < config.minAffinity) {
              issues.push(issue(
                'balance-overflow',
                'warn',
                `选项「${choice.text}」的好感变化 ${effect.affinityChange} 可能导致角色 ${charConfig.name} 好感低于下限 ${config.minAffinity}`,
                `event[${event.id}].choice[${choice.id}]`
              ))
            }
          }
        }

        if (effect.moodChange !== undefined) {
          if (effect.moodChange > config.maxMood) {
            issues.push(issue(
              'balance-overflow',
              'warn',
              `选项「${choice.text}」的心情变化 ${effect.moodChange} 超过心情上限 ${config.maxMood}`,
              `event[${event.id}].choice[${choice.id}]`
            ))
          }
          if (effect.moodChange < -config.maxMood) {
            issues.push(issue(
              'balance-overflow',
              'warn',
              `选项「${choice.text}」的心情变化 ${effect.moodChange} 超过心情下限 ${config.minMood}`,
              `event[${event.id}].choice[${choice.id}]`
            ))
          }
        }
      }

      if (choice.resourceChange !== undefined && choice.resourceChange < 0) {
        if (Math.abs(choice.resourceChange) > config.initialResources) {
          issues.push(issue(
            'balance-resource',
            'warn',
            `选项「${choice.text}」消耗 ${Math.abs(choice.resourceChange)} 代币超过初始资源 ${config.initialResources}，新玩家可能负担不起`,
            `event[${event.id}].choice[${choice.id}]`
          ))
        }
      }
    }
  }

  for (const gift of config.gifts) {
    if (gift.price > config.initialResources) {
      issues.push(issue(
        'balance-resource',
        'warn',
        `礼物「${gift.name}」价格 ${gift.price} 超过初始资源 ${config.initialResources}，新玩家无法购买`,
        `gift[${gift.id}]`
      ))
    }
    if (gift.price <= 0) {
      issues.push(issue(
        'balance-resource',
        'error',
        `礼物「${gift.name}」价格 ${gift.price} 无效，必须大于 0`,
        `gift[${gift.id}]`
      ))
    }
  }
}

function validateEventTriggerFeasibility(
  config: GameConfig,
  characterIds: Set<string>,
  issues: ValidationIssue[]
) {
  const hasIntroEvent = (charId: string) =>
    config.events.some(e =>
      e.characterId === charId &&
      e.triggerCondition.minDay === 1 &&
      !e.triggerCondition.minAffinity
    )

  for (const char of config.characters) {
    if (char.unlocked && !char.hidden && !hasIntroEvent(char.id)) {
      issues.push(issue(
        'event-missing-intro',
        'warn',
        `已解锁角色「${char.name}」没有第 1 天的引导事件，玩家可能不知道如何与之互动`,
        `character[${char.id}]`
      ))
    }
  }

  for (const event of config.events) {
    const cond = event.triggerCondition

    if (cond.minDay !== undefined && cond.maxDay !== undefined && cond.minDay > cond.maxDay) {
      issues.push(issue(
        'event-trigger-impossible',
        'error',
        `触发条件的 minDay(${cond.minDay}) > maxDay(${cond.maxDay})，事件永远不会触发`,
        `event[${event.id}]`
      ))
    }

    if (cond.minAffinity !== undefined && cond.maxAffinity !== undefined && cond.minAffinity > cond.maxAffinity) {
      issues.push(issue(
        'event-trigger-impossible',
        'error',
        `触发条件的 minAffinity(${cond.minAffinity}) > maxAffinity(${cond.maxAffinity})，事件永远不会触发`,
        `event[${event.id}]`
      ))
    }

    if (cond.characterId && cond.minAffinity !== undefined && cond.minAffinity > config.maxAffinity) {
      issues.push(issue(
        'event-trigger-impossible',
        'error',
        `触发条件要求好感度 ${cond.minAffinity} 超过上限 ${config.maxAffinity}，事件永远不会触发`,
        `event[${event.id}]`
      ))
    }
  }
}

function validateDuplicateIds(
  config: GameConfig,
  issues: ValidationIssue[]
) {
  const charIdCounts = new Map<string, number>()
  for (const c of config.characters) {
    charIdCounts.set(c.id, (charIdCounts.get(c.id) || 0) + 1)
  }
  for (const [id, count] of charIdCounts) {
    if (count > 1) {
      issues.push(issue('duplicate-id', 'error', `角色 ID 重复: ${id}（出现 ${count} 次）`, `character[${id}]`))
    }
  }

  const eventIdCounts = new Map<string, number>()
  for (const e of config.events) {
    eventIdCounts.set(e.id, (eventIdCounts.get(e.id) || 0) + 1)
  }
  for (const [id, count] of eventIdCounts) {
    if (count > 1) {
      issues.push(issue('duplicate-id', 'error', `事件 ID 重复: ${id}（出现 ${count} 次）`, `event[${id}]`))
    }
  }

  const cardIdCounts = new Map<string, number>()
  for (const c of config.cards) {
    cardIdCounts.set(c.id, (cardIdCounts.get(c.id) || 0) + 1)
  }
  for (const [id, count] of cardIdCounts) {
    if (count > 1) {
      issues.push(issue('duplicate-id', 'error', `卡牌 ID 重复: ${id}（出现 ${count} 次）`, `card[${id}]`))
    }
  }

  const giftIdCounts = new Map<string, number>()
  for (const g of config.gifts) {
    giftIdCounts.set(g.id, (giftIdCounts.get(g.id) || 0) + 1)
  }
  for (const [id, count] of giftIdCounts) {
    if (count > 1) {
      issues.push(issue('duplicate-id', 'error', `礼物 ID 重复: ${id}（出现 ${count} 次）`, `gift[${id}]`))
    }
  }
}

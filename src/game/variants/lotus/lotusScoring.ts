// 枞阳有钻麻将结算：杠牌不即时收取积分（仅在胡牌时按明/补杠 +1 倍、暗杠 +2 倍计入最终得分）；
// 胡牌按 lotusRules 的收付表结算（未胡三家都要支付，庄家双倍，点炮者双倍）。
import type { GamePlayer, ScoreDelta } from '../../core/contracts/types'
import type { WinSettlement } from './lotusRules'

/** 杠牌不即时收付积分，返回空变更列表；最终得分加倍在胡牌结算（scoreFan）中计算。 */
export function applyKongScore(
  _players: GamePlayer[],
  _kongPlayerIndex: number,
  _type: 'discard' | 'concealed' | 'added',
  _fromIndex: number | null = null,
): ScoreDelta[] {
  return []
}

/**
 * 按收付表向未胡三家收款并计入赢家。
 * settlement 已按赢家身份（庄/闲、自摸/点炮）编码了庄支付额与非庄支付额；
 * 点炮时再由 sourceIndex 标记点炮者，将该玩家的支付额翻倍。
 * 平收番型（settlement.flat，如天胡/地胡）三家等额，不做点炮者翻倍。
 */
export function applyWinScore(
  players: GamePlayer[],
  winnerIndex: number,
  settlement: WinSettlement,
  dealerIndex: number,
  sourceIndex: number | null = null,
  caughtPaofengSeat?: number,
): number {
  let totalWon = 0
  const payments = players.map((_player, index) => {
    if (index === winnerIndex) return 0
    const basePayment = index === dealerIndex ? settlement.dealerPays : settlement.nonDealerPays
    return !settlement.flat && index === sourceIndex ? basePayment * 2 : basePayment
  })
  totalWon = payments.reduce((sum, amount) => sum + amount, 0)
  if (caughtPaofengSeat != null && players[caughtPaofengSeat] && caughtPaofengSeat !== winnerIndex) {
    players[caughtPaofengSeat].score -= totalWon
  } else {
    players.forEach((player, index) => {
      const payment = payments[index]
      if (payment > 0) player.score -= payment
    })
  }
  players[winnerIndex].score += totalWon
  return totalWon
}

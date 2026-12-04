import type { RoundResult } from '../contracts/gamePort'
import type { EndGameOptions, GamePlayer, MatchType } from '../contracts/types'

type MatchProgressResult = Pick<RoundResult, 'draw' | 'winnerIndex' | 'dealerTenpai'>

export function resolveWinTile(winner: GamePlayer, options: EndGameOptions = {}) {
  if (options.fourRed) return 'red' as const
  return options.winTile
    ?? winner.hand[winner.drawnTileIndex]
    ?? winner.hand[winner.hand.length - 1]
}

export function advanceMatchState({ round, dealer, honba, result, playerCount = 4 }: {
  round: number
  dealer: number
  honba: number
  matchType?: MatchType
  result: MatchProgressResult
  scores?: number[]
  playerCount?: number
}) {
  const dealerKeepsSeat = (!result.draw && result.winnerIndex === dealer)
    || (result.draw && result.dealerTenpai)
  const next = dealerKeepsSeat
    ? { round, dealer, honba: honba + 1 }
    : { round: round + 1, dealer: (dealer + 1) % playerCount, honba: 0 }
  return {
    ...next,
    // 无限局不设局数上限，也不因负分自动终局；由玩家在结算页主动点击「结束本场」。
    finished: false,
  }
}

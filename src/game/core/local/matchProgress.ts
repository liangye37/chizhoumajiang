import type { RoundResult } from '../contracts/gamePort'
import type { EndGameOptions, GamePlayer } from '../contracts/types'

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
  result: MatchProgressResult
  playerCount?: number
}) {
  const dealerKeepsSeat = (!result.draw && result.winnerIndex === dealer)
    || (result.draw && result.dealerTenpai)
  return dealerKeepsSeat
    ? { round, dealer, honba: honba + 1 }
    : { round: round + 1, dealer: (dealer + 1) % playerCount, honba: 0 }
}

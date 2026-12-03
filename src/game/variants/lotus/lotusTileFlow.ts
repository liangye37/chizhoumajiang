import { createTileFlowExecutor } from '../../shared/runtime/tileFlowExecutor'
import type { LotusController } from './lotusControllers'
import type { LotusGameState } from './lotusState'
import type { createLotusTurnOrchestrator } from './lotusTurnOrchestrator'
import { sortTilesWithJokers } from '../../core/rules/tiles'
import { isLotusWallExhausted, takeLotusSlotTailTile } from './lotusWall'
import type { FollowDealerTracker } from '../../shared/runtime/followDealer'
import type { GamePlayer, TileType } from '../../core/contracts/types'

interface LotusTileFlowOptions {
  state: LotusGameState
  controllers: LotusController[]
  getTurnOrchestrator(): ReturnType<typeof createLotusTurnOrchestrator>
  endDraw(): unknown
  playSound(name: string, volume?: number): unknown
  playSoundAndWait?: (name: string, volume?: number) => Promise<void>
  shouldAnnounceDiscard?: (playerIndex: number, player: GamePlayer) => boolean
  later(callback: () => void, delay: number): number
  stopCountdown(): void
  followDealer?: FollowDealerTracker
  handleSpecialDraw?: (
    playerIndex: number,
    tile: TileType,
    drawAgain: () => Promise<boolean>,
  ) => Promise<boolean | undefined>
}

export function createLotusTileFlow(options: LotusTileFlowOptions) {
  const markFlipBottomIfTaken = (removed: { stackIndex: number; layer: 0 | 1 } | undefined) => {
    if (
      removed
      && options.state.flipStack.value != null
      && removed.stackIndex === options.state.flipStack.value
      && removed.layer === 0
    ) {
      options.state.flipBottomTile.value = null
    }
  }
  return createTileFlowExecutor({
    ...options,
    sortHand: (hand) => sortTilesWithJokers(hand, options.state.jokerTiles.value),
    getTurnFlow: options.getTurnOrchestrator,
    isWallExhausted: () => isLotusWallExhausted(options.state.wall.value, options.state.wallSlots.value),
    takeHeadTile: (wall) => {
      if (options.state.wallSlots.value.length === wall.length) {
        markFlipBottomIfTaken(options.state.wallSlots.value.shift())
      }
      return wall.shift() ?? null
    },
    takeTailTile: (wall, headDrawn) => takeLotusSlotTailTile(
      wall,
      options.state.wallSlots.value,
      headDrawn,
      markFlipBottomIfTaken,
    ),
  })
}

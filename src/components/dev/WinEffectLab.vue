<script setup lang="ts">
import { TABLE_THEME_OPTIONS, type TableThemeName } from '../../theme/themeIdentity'

defineProps<{
  open: boolean
  themeName?: TableThemeName
}>()
const emit = defineEmits<{
  previewWin: [seat: number, options?: { robbedKong?: boolean }]
  previewDraw: []
  previewKong: [mode: 'concealed' | 'added' | 'both']
  previewFourRed: []
  changeTheme: [theme: TableThemeName]
}>()

const seats = ['本家', '下家', '对家', '上家']
</script>

<template>
  <aside v-if="open" class="win-effect-lab" aria-label="胡牌特效测试面板">
    <strong>五主题快速切换</strong>
    <div class="theme-switch-debug" role="group" aria-label="快速切换牌桌主题">
      <button
        v-for="option in TABLE_THEME_OPTIONS"
        :key="option.value"
        type="button"
        :class="{ active: themeName === option.value }"
        :aria-pressed="themeName === option.value"
        :data-testid="`win-lab-theme-${option.value}`"
        @click="emit('changeTheme', option.value)"
      >{{ option.label }}</button>
    </div>
    <strong>胡牌特效测试</strong>
    <div v-for="(seat, index) in seats" :key="seat">
      <span>{{ seat }}</span>
      <button type="button" :data-testid="`win-self-${index}`" @click="emit('previewWin', index)">自摸</button>
      <button type="button" :data-testid="`win-rob-${index}`" @click="emit('previewWin', index, { robbedKong: true })">抢杠胡</button>
    </div>
    <strong>流局测试</strong>
    <div class="draw-debug">
      <span>全桌</span>
      <button type="button" data-testid="round-draw" @click="emit('previewDraw')">流局</button>
    </div>
    <strong>杠选牌测试</strong>
    <div class="kong-debug">
      <span>本家</span>
      <button type="button" data-testid="kong-concealed" @click="emit('previewKong', 'concealed')">暗杠</button>
      <button type="button" data-testid="kong-added" @click="emit('previewKong', 'added')">补杠</button>
      <button type="button" data-testid="kong-both" @click="emit('previewKong', 'both')">双杠</button>
    </div>
    <strong>红中测试</strong>
    <div class="kong-debug">
      <span>本家</span>
      <button type="button" data-testid="four-red" @click="emit('previewFourRed')">四红中</button>
    </div>
  </aside>
</template>

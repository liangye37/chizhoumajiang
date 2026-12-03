<script setup lang="ts">
interface Props {
  matchName: string
  matchDescription: string
  ruleName: string
  ruleDescription: string
}

defineProps<Props>()
</script>

<template>
  <section class="game-settings" aria-label="对局设置">
    <p class="game-settings-title">对局设置</p>
    <dl class="game-settings-row">
      <dt>玩法</dt>
      <dd>
        <strong>{{ ruleName }}</strong>
        <small>{{ ruleDescription }}</small>
      </dd>
    </dl>
  </section>
</template>

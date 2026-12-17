<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  LLM_DECISION_TIMEOUT_MS, LLM_PROVIDER_TYPES, LLM_TTS_VOICE_OPTIONS, PROVIDER_TEMPLATES, emptyLlmSettings, normalizeBaseUrl, newPresetId, parseLlmSettingsJson, readLlmSettings, saveLlmSettings, serializeLlmSettings,
  type LlmProviderPreset, type LlmSettings,
} from '../../game/llm/config'
import { defaultNicknameFor } from '../../game/llm/persona'
import { testLlmConnection } from '../../game/llm/client'
import { quotaStatus } from '../../game/llm/providerAvailability'
import { inferProviderDialect, resolveReasoningPolicy } from '../../game/llm/reasoningPolicy'
import type { LlmControllerStats } from '../../game/llm/llmController'
import { LOCAL_LLM_SEAT_OPTIONS } from './seatAssignment'
import type { TableThemeName } from '../../theme/themeIdentity'
import { themePresentationByName, themePresentationCssVariables } from '../../theme/themePresentation'

const props = defineProps<{
  open: boolean
  messages: string[]
  stats: LlmControllerStats
  themeName?: TableThemeName
}>()
const emit = defineEmits<{ close: []; saved: [] }>()
const activeTheme = computed(() => props.themeName ?? 'jade')
const themeStyle = computed(() => themePresentationCssVariables(themePresentationByName(activeTheme.value)))

/** 工作副本（打开时从存储载入；保存时整体写回） */
const settings = ref<LlmSettings>(emptyLlmSettings())
const selectedId = ref<string | null>(null)
const templateIndex = ref(0)
const savedMark = ref(false)
const testing = ref(false)
const testResult = ref<{ ok: boolean; message: string } | null>(null)
const importInput = ref<HTMLInputElement | null>(null)
const transferStatus = ref<{ ok: boolean; message: string } | null>(null)

const MAX_IMPORT_BYTES = 1024 * 1024

const selected = computed(() => settings.value.presets.find((preset) => preset.id === selectedId.value) ?? null)
const selectedQuotaStatus = computed(() => selected.value ? quotaStatus(selected.value) : 'available')
const pausedPresets = computed(() => settings.value.presets.filter(p => quotaStatus(p) !== 'available'))
const selectedReasoningPolicy = computed(() => selected.value ? resolveReasoningPolicy(selected.value) : null)
const selectedUsesDivergentGlmRelay = computed(() => {
  const preset = selected.value
  if (!preset || inferProviderDialect(preset.baseUrl) !== 'orcarouter') return false
  const model = preset.model.trim().toLowerCase().split('/').pop() ?? ''
  return selectedReasoningPolicy.value?.providerType === 'glm' && /^glm-5\.3-flash(?:[.-]|$)/.test(model)
})
const selectedUnknownModelWarning = computed(
  () => selectedReasoningPolicy.value?.mode === 'unknown'
    ? '不在能力矩阵内的型号：无法自动关闭思考；若该型号默认思考，回复正文会为空'
    : null,
)
function load() {
  settings.value = readLlmSettings()
  selectedId.value = settings.value.activeId ?? settings.value.presets[0]?.id ?? null
  savedMark.value = false
  testResult.value = null
  transferStatus.value = null
}

watch(() => props.open, (open) => { if (open) load() })

function save() {
  // 清理空预置（无 baseUrl/key/model 的残壳）
  settings.value.presets = settings.value.presets.filter((preset) => preset.baseUrl || preset.apiKey || preset.model)
  if (!settings.value.activeId || !settings.value.presets.some((preset) => preset.id === settings.value.activeId)) {
    settings.value.activeId = settings.value.presets[0]?.id ?? null
  }
  saveLlmSettings(settings.value)
  savedMark.value = true
  testResult.value = null
  emit('saved')
}

function addFromTemplate() {
  const chosen = templateIndex.value
  const template = PROVIDER_TEMPLATES[chosen] ?? PROVIDER_TEMPLATES[PROVIDER_TEMPLATES.length - 1]
  const isCustomTemplate = chosen >= PROVIDER_TEMPLATES.length - 1
  const preset: LlmProviderPreset = {
    id: newPresetId(),
    name: template.name,
    providerType: template.providerType,
    baseUrl: template.baseUrl,
    apiKey: '',
    model: template.model,
    style: '稳健',
    timeoutMs: LLM_DECISION_TIMEOUT_MS,
    timeoutEnabled: true,
    ttsVoiceKey: 'auto',
    ...(isCustomTemplate ? { fromCustomTemplate: true } : {}),
  }
  settings.value.presets.push(preset)
  selectedId.value = preset.id
  if (!settings.value.activeId) settings.value.activeId = preset.id
  savedMark.value = false
}

function removeSelected() {
  const target = selected.value
  if (!target) return
  settings.value.presets = settings.value.presets.filter((preset) => preset.id !== target.id)
  if (settings.value.activeId === target.id) {
    settings.value.activeId = settings.value.presets[0]?.id ?? null
  }
  settings.value.seatIds = settings.value.seatIds.map((seatId) => (seatId === target.id ? null : seatId))
  selectedId.value = settings.value.activeId
}

function clearKey() {
  if (selected.value) selected.value.apiKey = ''
  savedMark.value = true
}

async function testConnection() {
  const preset = selected.value
  if (!preset) return
  testing.value = true
  testResult.value = null
  try {
    const url = normalizeBaseUrl(preset.baseUrl)
    const result = await testLlmConnection({
      providerType: preset.providerType,
      baseUrl: preset.baseUrl,
      apiKey: preset.apiKey,
      model: preset.model,
      style: preset.style,
      timeoutMs: preset.timeoutMs,
      timeoutEnabled: true,
    })
    testResult.value = result.ok && !url ? { ok: false, message: 'baseUrl 非法（检查协议与地址，不支持带账号信息的链接）' } : result
  } finally {
    testing.value = false
  }
}

function exportSettingsJson() {
  const blob = new Blob([serializeLlmSettings(settings.value)], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `chizhou-llm-settings-${new Date().toISOString().slice(0, 10)}.json`
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)
  transferStatus.value = { ok: true, message: 'JSON 已导出（不含 API Key）' }
}

function chooseImportFile() {
  importInput.value?.click()
}

async function importSettingsJson(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  transferStatus.value = null
  try {
    if (!file.name.toLowerCase().endsWith('.json')) throw new Error('请选择 .json 文件')
    if (file.size > MAX_IMPORT_BYTES) throw new Error('JSON 文件不能超过 1 MB')
    settings.value = parseLlmSettingsJson(await file.text(), settings.value)
    selectedId.value = settings.value.activeId ?? settings.value.presets[0]?.id ?? null
    savedMark.value = false
    testResult.value = null
    transferStatus.value = { ok: true, message: '已导入，请检查配置后点击“保存”' }
  } catch (error) {
    transferStatus.value = {
      ok: false,
      message: error instanceof Error ? error.message : '导入失败',
    }
  }
}

function presetName(id: string | null): string {
  return settings.value.presets.find((preset) => preset.id === id)?.name ?? '跟随默认'
}
</script>

<template>
  <Teleport to="body">
    <section
      v-if="props.open"
      class="llm-panel"
      :data-table-theme="activeTheme"
      :style="themeStyle"
      data-teleport-surface="llm-settings"
      aria-label="AI 设置"
    >
      <header>
        <h2>AI 大模型</h2>
        <button class="llm-close" data-action-role="light" aria-label="关闭" data-testid="llm-close" @click="emit('close')">✕</button>
      </header>

      <p class="llm-hint">
        单机人机的 AI 玩家可接入大模型决策（出牌/吃碰杠），可添加多个供应商并<b>给不同座位分配不同模型</b>。
        <b>联机房间不走这里：</b>空位大模型由<b>服务端注册的提供商</b>提供（建房时在房间面板为每个空位选择，
        如「大肥鱼（激进）」，key 全在服务端），无需在本页填写 Key。
        修改后保存，开局时生效；开局后不能继续修改。Key 仅保存在本浏览器、仅浏览器直连所填供应商。
      </p>

      <label class="llm-row">
        <span>启用</span>
        <input v-model="settings.enabled" type="checkbox" data-testid="llm-enabled">
      </label>

      <!-- 供应商列表 -->
      <div class="llm-provider-list" data-testid="llm-provider-list">
        <button
          v-for="preset in settings.presets" :key="preset.id"
          class="llm-provider-item" :class="{ active: preset.id === selectedId, default: preset.id === settings.activeId }"
          data-testid="llm-provider-item" @click="selectedId = preset.id"
        >
          <b>{{ preset.name }}</b>
          <span>{{ preset.model || preset.baseUrl || '（未配置）' }}</span>
        </button>
        <div class="llm-provider-add">
          <select v-model.number="templateIndex" data-testid="llm-template" aria-label="添加模板">
            <option v-for="(template, index) in PROVIDER_TEMPLATES" :key="template.name" :value="index">{{ template.name }}</option>
          </select>
          <button data-testid="llm-add" data-action-role="secondary" @click="addFromTemplate">＋添加</button>
        </div>
      </div>

      <!-- 所选供应商编辑 -->
      <template v-if="selected">
        <div class="llm-seat-assign">
          <p class="llm-sub-title">座位分配（谁用哪个模型 + 什么风格）</p>
          <button
            class="llm-seat-row" :class="{ chosen: settings.activeId === selected.id }"
            data-testid="llm-seat-default" @click="settings.activeId = selected.id"
          >
            <span>默认预置：</span><b>{{ settings.activeId === selected.id ? '✓ ' + selected.name : presetName(settings.activeId) }}</b>
          </button>
          <label v-for="option in LOCAL_LLM_SEAT_OPTIONS" :key="option.seat" class="llm-seat-row">
            <span>{{ option.label }}：</span>
            <div class="llm-seat-picks">
              <select v-model="settings.seatIds[option.seat]" :data-seat="option.seat" data-testid="llm-seat" @click.stop>
                <option :value="null">跟随默认（{{ presetName(settings.activeId) }}）</option>
                <option v-for="preset in settings.presets" :key="preset.id" :value="preset.id">{{ preset.name }}</option>
              </select>
              <select v-model="settings.seatStyles[option.seat]" :data-seat="option.seat" data-testid="llm-seat-style" @click.stop>
                <option :value="null">风格：跟随</option>
                <option value="激进">激进</option>
                <option value="稳健">稳健</option>
                <option value="话痨">话痨</option>
                <option value="高冷">高冷</option>
              </select>
            </div>
          </label>
        </div>

        <label class="llm-row">
          <span>名称</span>
          <input v-model="selected.name" type="text" data-testid="llm-name">
        </label>
        <label class="llm-row">
          <span>昵称</span>
          <input
            v-model="selected.nickname" type="text" data-testid="llm-nickname"
            :placeholder="`默认：${defaultNicknameFor(selected.baseUrl, selected.name)}（对局显示：仅昵称）`"
          >
        </label>
        <label v-if="selected.fromCustomTemplate" class="llm-row">
          <span>头像文件夹</span>
          <input
            v-model="selected.avatarFolder" type="text" data-testid="llm-avatar-folder"
            placeholder="如 gpt；留空=按 URL/模型自动识别"
          >
        </label>
        <label class="llm-row">
          <span>供应商协议</span>
          <select v-model="selected.providerType" data-testid="llm-provider-type">
            <option v-for="item in LLM_PROVIDER_TYPES" :key="item.value" :value="item.value">{{ item.label }}</option>
          </select>
        </label>
        <label class="llm-row">
          <span>Base URL</span>
          <input v-model="selected.baseUrl" type="text" placeholder="https://api.deepseek.com/v1" data-testid="llm-base-url" spellcheck="false">
        </label>
        <label class="llm-row">
          <span>API Key</span>
          <input v-model="selected.apiKey" type="password" autocomplete="off" placeholder="sk-…" data-testid="llm-api-key">
        </label>
        <label class="llm-row">
          <span>模型</span>
          <input v-model="selected.model" type="text" placeholder="deepseek-v4-flash" data-testid="llm-model" spellcheck="false">
        </label>
        <p
          v-if="selectedUsesDivergentGlmRelay"
          class="llm-provider-warning" data-testid="llm-divergent-relay-warning"
        >该中转模型行为与官方不一致，建议改用官方 API</p>
        <p
          v-else-if="selectedReasoningPolicy?.mode === 'always-on'"
          class="llm-provider-warning" data-testid="llm-always-thinking-warning"
        >该模型始终思考</p>
        <p
          v-else-if="selectedUnknownModelWarning"
          class="llm-provider-warning" data-testid="llm-unknown-model-warning"
        >{{ selectedUnknownModelWarning }}</p>
        <label class="llm-row">
          <span>牌桌超时</span>
          <span class="llm-timeout-toggle">
            <input v-model="selected.timeoutEnabled" type="checkbox" data-testid="llm-timeout-enabled">
            {{ selected.timeoutEnabled !== false ? '开启（40秒）' : '关闭（永不超时）' }}
          </span>
        </label>
        <label class="llm-row">
          <span>风格</span>
          <select v-model="selected.style" data-testid="llm-style">
            <option value="激进">激进</option>
            <option value="稳健">稳健</option>
            <option value="话痨">话痨</option>
            <option value="高冷">高冷</option>
          </select>
        </label>
        <label class="llm-row">
          <span>单机音色</span>
          <select v-model="selected.ttsVoiceKey" data-testid="llm-tts-voice">
            <option v-for="voice in LLM_TTS_VOICE_OPTIONS" :key="voice.value" :value="voice.value">
              {{ voice.label }}
            </option>
          </select>
        </label>

        <div class="llm-actions">
          <button data-testid="llm-remove" data-action-role="danger" @click="removeSelected">删除该供应商</button>
        </div>
      </template>

      <div class="llm-actions">
        <button data-testid="llm-save" data-action-role="primary" @click="save">保存</button>
        <button data-testid="llm-test" data-action-role="secondary" :disabled="!selected || testing" @click="testConnection">
          {{ testing ? '测试中…' : selectedQuotaStatus !== 'available' ? '重新连接' : '测试连接' }}
        </button>
        <button data-testid="llm-clear-key" data-action-role="danger" :disabled="!selected" @click="clearKey">清除当前 Key</button>
        <button data-testid="llm-export-json" data-action-role="light" :disabled="settings.presets.length === 0" @click="exportSettingsJson">导出 JSON</button>
        <button data-testid="llm-import-json" data-action-role="light" @click="chooseImportFile">导入 JSON</button>
        <input
          ref="importInput" class="llm-import-input" type="file" accept="application/json,.json"
          data-testid="llm-import-file" @change="importSettingsJson"
        >
      </div>
        <p class="llm-transfer-hint">导出文件不包含 API Key；导入后需检查并点击保存。</p>
        <p v-for="preset in pausedPresets" :key="preset.id" class="llm-status err" role="status">
          {{ preset.name }}：{{ quotaStatus(preset) === 'probing' ? '正在重新连接' : '额度耗尽，已暂停请求' }}，暂由本地 AI 接管。补充额度后选择此配置并点击“重新连接”。
        </p>
      <p v-if="savedMark" class="llm-status ok">已保存（开局时生效）</p>
      <p v-if="testResult" class="llm-status" :class="testResult.ok ? 'ok' : 'err'">{{ testResult.message }}</p>
      <p v-if="transferStatus" class="llm-status" :class="transferStatus.ok ? 'ok' : 'err'">{{ transferStatus.message }}</p>

      <div class="llm-stats">
        <h3>本局 AI 统计</h3>
        <p>请求 {{ stats.requests }} · 思考 {{ stats.thinkingRequests ?? 0 }} · 升级 {{ stats.enhancedReasoningRequests ?? stats.reasoningRequests ?? 0 }} · 成功 {{ stats.successes }} · 回退 {{ stats.fallbacks }} · 吐槽 {{ stats.messages }}</p>
        <ul v-if="messages.length" class="llm-messages">
          <li v-for="(message, index) in [...messages].reverse()" :key="index">{{ message }}</li>
        </ul>
      </div>
    </section>
  </Teleport>
</template>

<style scoped>
/* Teleport 表面显式接收 ThemePresentation 变量；统一表面/控件工艺且保持五主题指纹区分。 */
.llm-panel {
  --scrollbar-thumb: var(--theme-accent);
  --scrollbar-track: var(--theme-panel);
  position: fixed;
  z-index: 100;
  top: 0;
  right: 0;
  bottom: 0;
  width: min(420px, 94vw);
  padding: 24px 22px 28px;
  overflow: auto;
  overscroll-behavior: contain;
  border-left: 1px solid var(--theme-border);
  background: var(--theme-panel-glass, linear-gradient(160deg, var(--theme-panel-elevated), var(--theme-panel) 65%));
  box-shadow: -22px 0 60px rgba(0, 0, 0, .65), inset 1px 0 0 rgba(255, 255, 255, .1);
  color: var(--theme-text);
  color-scheme: dark;
  font-size: 13px;
  scrollbar-width: auto;
  scrollbar-color: var(--scrollbar-thumb) var(--scrollbar-track);
}
@supports not (scrollbar-color: auto) {
  .llm-panel::-webkit-scrollbar { width: 10px; }
  .llm-panel::-webkit-scrollbar-track { background: var(--scrollbar-track); }
  .llm-panel::-webkit-scrollbar-thumb { background: var(--scrollbar-thumb); border-radius: 8px; }
}
.llm-panel header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 14px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--theme-border-subtle, color-mix(in oklab, var(--theme-border) 32%, transparent));
}
.llm-panel h2 { margin: 0; color: var(--theme-text); font-size: 19px; letter-spacing: .1em; }
.llm-close {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border: 1px solid var(--theme-border-subtle, color-mix(in oklab, var(--theme-border) 36%, transparent));
  border-radius: 50%;
  background: color-mix(in oklab, var(--theme-panel) 75%, transparent);
  color: var(--theme-text-muted);
  font-size: 15px;
  cursor: pointer;
  transition: border-color .16s ease, color .16s ease, background .16s ease;
}
.llm-close:hover {
  border-color: var(--theme-accent);
  background: var(--theme-panel-elevated);
  color: var(--theme-text);
}
.llm-hint {
  margin: 0 0 12px;
  padding: 10px 12px;
  border: 1px solid var(--theme-border-subtle, color-mix(in oklab, var(--theme-border) 24%, transparent));
  border-radius: 9px;
  background: color-mix(in oklab, var(--theme-panel) 62%, transparent);
  color: var(--theme-text-muted);
  font-size: 12px;
  line-height: 1.65;
}
.llm-hint strong,
.llm-hint b { color: var(--theme-accent-text); }
.llm-row { display: grid; grid-template-columns: 84px 1fr; align-items: center; gap: 10px; margin: 9px 0; }
.llm-row > span { color: var(--theme-text-muted); font-weight: 600; }
.llm-provider-warning { margin: -2px 0 9px 94px; color: var(--theme-warning); font-size: 11px; line-height: 1.5; }
.llm-timeout-toggle { display: flex; align-items: center; gap: 8px; color: var(--theme-text) !important; }
.llm-timeout-toggle input { min-width: auto; }
.llm-row input,
.llm-row select,
.llm-seat-row select,
.llm-provider-add select {
  min-width: 0;
  padding: 7px 10px;
  border: 1px solid var(--theme-border-subtle, color-mix(in oklab, var(--theme-border) 42%, transparent));
  border-radius: 8px;
  background: color-mix(in oklab, var(--theme-surface) 38%, var(--theme-panel));
  color: var(--theme-text);
  transition: border-color .16s ease, box-shadow .16s ease;
}
.llm-row input:hover,
.llm-row select:hover,
.llm-seat-row select:hover,
.llm-provider-add select:hover {
  border-color: color-mix(in oklab, var(--theme-accent) 62%, var(--theme-border));
}
.llm-row input::placeholder { color: var(--theme-text-muted); opacity: .88; }
.llm-panel input[type="checkbox"] { accent-color: var(--theme-accent); }
.llm-provider-list { display: flex; flex-direction: column; gap: 7px; margin: 12px 0; }
.llm-provider-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 9px 11px;
  border: 1px solid var(--theme-border-subtle, color-mix(in oklab, var(--theme-border) 28%, transparent));
  border-radius: 9px;
  background: color-mix(in oklab, var(--theme-panel) 54%, transparent);
  color: var(--theme-text);
  cursor: pointer;
  text-align: left;
  transition: border-color .16s ease, background .16s ease, box-shadow .16s ease;
}
.llm-provider-item:hover {
  border-color: color-mix(in oklab, var(--theme-accent) 56%, transparent);
  background: color-mix(in oklab, var(--theme-accent) 8%, var(--theme-panel));
}
.llm-provider-item b { color: var(--theme-text); }
.llm-provider-item span { max-width: 55%; overflow: hidden; font-size: 11px; color: var(--theme-text-muted); text-overflow: ellipsis; white-space: nowrap; }
.llm-provider-item.active {
  border-color: var(--theme-accent);
  background: color-mix(in oklab, var(--theme-accent) 14%, var(--theme-panel-elevated));
  box-shadow: inset 3px 0 var(--theme-accent);
}
.llm-provider-item.default::after {
  content: '默认';
  margin-left: 6px;
  padding: 1px 6px;
  border: 1px solid color-mix(in oklab, var(--theme-accent) 54%, transparent);
  border-radius: 999px;
  background: color-mix(in oklab, var(--theme-accent) 16%, transparent);
  color: var(--theme-accent-text);
  font-size: 10px;
  font-weight: 700;
}
.llm-provider-add { display: flex; gap: 8px; }
.llm-provider-add select { flex: 1; min-width: 0; }
.llm-provider-add button,
.llm-actions button {
  padding: 8px 14px;
  border: 1px solid var(--theme-badge-border, var(--theme-border));
  border-radius: 18px;
  background: var(--theme-badge-bg, transparent);
  color: var(--theme-accent-text);
  cursor: pointer;
  font-size: 12px;
  font-weight: 700;
  transition: border-color .16s ease, filter .16s ease, transform .14s ease;
}
.llm-provider-add button:enabled:hover,
.llm-actions button:enabled:hover {
  border-color: var(--theme-accent);
  filter: brightness(1.08);
}
.llm-seat-assign {
  margin: 12px 0;
  padding: 11px 12px;
  border: 1px solid var(--theme-border-subtle, color-mix(in oklab, var(--theme-border) 28%, transparent));
  border-radius: 10px;
  background: color-mix(in oklab, var(--theme-panel) 62%, transparent);
}
.llm-sub-title { margin: 0 0 8px; color: var(--theme-text-muted); font-size: 11px; font-weight: 700; letter-spacing: .12em; }
.llm-seat-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: 6px 0; }
.llm-seat-row.chosen { color: var(--theme-accent-text); }
button.llm-seat-row {
  width: 100%;
  padding: 7px 9px;
  border: 1px solid transparent;
  border-radius: 7px;
  background: transparent;
  color: var(--theme-text);
  text-align: left;
  cursor: pointer;
}
button.llm-seat-row:hover {
  border-color: var(--theme-border-subtle);
  background: color-mix(in oklab, var(--theme-accent) 10%, transparent);
}
.llm-seat-picks { display: flex; gap: 6px; min-width: 0; flex: 1; justify-content: flex-end; }
.llm-seat-picks select { max-width: 55%; }
.llm-actions { display: flex; gap: 8px; margin-top: 14px; flex-wrap: wrap; }
.llm-actions button[data-action-role="primary"] {
  border-color: var(--theme-border-strong, var(--theme-border));
  background: var(--theme-cta-bg, var(--theme-button));
  color: var(--theme-cta-text, var(--theme-button-text));
  box-shadow: var(--theme-cta-shadow, 0 7px 20px rgba(0, 0, 0, .28));
  font-weight: 800;
}
.llm-actions button[data-action-role="danger"] {
  border-color: color-mix(in oklab, var(--theme-negative) 62%, transparent);
  background: color-mix(in oklab, var(--theme-negative) 12%, var(--theme-panel));
  color: var(--theme-negative);
}
.llm-actions button:disabled { filter: grayscale(.45); opacity: .5; box-shadow: none; cursor: default; }
.llm-panel button:focus-visible,
.llm-panel input:focus-visible,
.llm-panel select:focus-visible { outline: 3px solid var(--theme-accent); outline-offset: 2px; }
.llm-import-input { display: none; }
.llm-transfer-hint { margin: 8px 0 0; color: var(--theme-text-muted); font-size: 11px; line-height: 1.5; }
.llm-status { margin: 8px 0; font-weight: 600; }
.llm-status.ok { color: var(--theme-positive); }
.llm-status.err { color: var(--theme-negative); }
.llm-stats {
  margin-top: 16px;
  padding-top: 12px;
  border-top: 1px solid var(--theme-border-subtle, color-mix(in oklab, var(--theme-border) 24%, transparent));
  font-variant-numeric: tabular-nums;
}
.llm-stats h3 { margin: 0 0 5px; color: var(--theme-text-muted); font-size: 12px; letter-spacing: .16em; }
.llm-messages { margin: 8px 0 0; padding: 0; list-style: none; }
.llm-messages li {
  margin: 5px 0;
  padding: 7px 10px;
  border: 1px solid var(--theme-border-subtle, transparent);
  border-radius: 8px;
  background: color-mix(in oklab, var(--theme-accent) 8%, var(--theme-panel));
  color: var(--theme-text);
}

.llm-panel[data-table-theme="happyMahjong"] { border-radius: 26px 0 0 26px; }
.llm-panel[data-table-theme="rosewood"] { border-left-width: 3px; border-radius: 5px 0 0 5px; }
.llm-panel[data-table-theme="llm"] { clip-path: polygon(12px 0,100% 0,100% 100%,0 100%,0 12px); }
.llm-panel[data-table-theme="llmAnime"] {
  border-left: 2px solid #2d2923;
  box-shadow: -5px 0 0 rgba(189,91,72,.32), -18px 0 48px rgba(0,0,0,.44);
}
.llm-panel[data-table-theme="llmAnime"] :is(input, select, .llm-provider-item, .llm-seat-assign, .llm-actions button, .llm-provider-add button) { border-radius: 7px; }
.llm-panel[data-table-theme="llmAnime"] .llm-provider-item { background: var(--theme-panel); }
.llm-panel[data-table-theme="llmAnime"] .llm-provider-item.active {
  border-color: var(--theme-accent);
  background: color-mix(in oklab, var(--theme-accent) 16%, var(--theme-panel));
  box-shadow: inset 4px 0 var(--theme-accent), 3px 3px 0 rgba(0,0,0,.22);
}
.llm-panel[data-table-theme="llmAnime"] .llm-actions button[data-action-role="primary"] {
  border: 2px solid #2d2923;
  background: var(--theme-button);
  color: var(--theme-button-text);
  box-shadow: 3px 3px 0 rgba(189,91,72,.36);
}
.llm-panel[data-table-theme="llmAnime"] button:enabled:hover { border-color: var(--theme-accent); }
.llm-panel[data-table-theme="llmAnime"] button:enabled:active { box-shadow: none; }
.llm-panel[data-table-theme="llmAnime"] .llm-actions button:disabled { box-shadow: none; }
.llm-panel[data-table-theme="llmAnime"] :is(.llm-hint strong, .llm-hint b, .llm-provider-item.default::after, .llm-seat-row.chosen, .llm-provider-add button, .llm-actions button:not([data-action-role="primary"]):not([data-action-role="danger"])) { color: var(--theme-accent-text); }
</style>

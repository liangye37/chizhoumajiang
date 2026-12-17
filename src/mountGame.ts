import { createApp } from 'vue'
import App from './App.vue'
import './style.css'

export function mountGame() {
  if (import.meta.env.DEV && new URLSearchParams(window.location.search).has('effectShowcase')) {
    void import('./components/dev/effect-showcase/EffectShowcase.vue').then(({ default: EffectShowcase }) => {
      createApp(EffectShowcase).mount('#app')
    })
    return
  }
  createApp(App).mount('#app')
}

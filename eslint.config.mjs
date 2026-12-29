// @ts-check
import withNuxt from './.nuxt/eslint.config.mjs'

export default withNuxt({
  rules: {
    'vue/multi-word-component-names': 'off',
    'vue/max-attributes-per-line': ['error', { singleline: 3 }]
  }
}, {
  // Playwright reads the fixtures a test wants from this pattern, even when it's none
  files: ['e2e/**'],
  rules: { 'no-empty-pattern': 'off' }
})

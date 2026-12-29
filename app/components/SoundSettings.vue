<script setup lang="ts">
import type { SoundEvent } from '~/composables/useSoundSettings'

const { enabled, volume, soundConfig, resetToDefaults } = useSoundSettings()
const { playSound, isSoundBlocked } = useSoundManager()

const soundEventLabels: Record<SoundEvent, string> = {
  messageReceived: 'Message received',
  messageSent: 'Message sent',
  aiResponse: 'Bot reply',
  userJoined: 'Someone joined',
  userLeft: 'Someone left'
}
</script>

<template>
  <div class="space-y-5">
    <USwitch
      v-model="enabled"
      label="Sound effects"
      description="Play a sound for new messages, bot replies, joins and leaves."
    />

    <UAlert
      v-if="enabled && isSoundBlocked"
      icon="i-ri-volume-mute-line"
      color="warning"
      variant="subtle"
      title="Your browser is blocking sound"
      description="Allow it once and Ramble can play sounds for this visit."
      :actions="[{ label: 'Allow sound', color: 'warning', variant: 'solid', size: 'xs', onClick: () => { playSound('messageReceived') } }]"
    />

    <template v-if="enabled">
      <UFormField :label="`Volume · ${Math.round(volume * 100)}%`">
        <USlider
          v-model="volume"
          :min="0"
          :max="1"
          :step="0.05"
        />
      </UFormField>

      <div class="divide-y divide-default">
        <div
          v-for="(label, event) in soundEventLabels"
          :key="event"
          class="flex items-center justify-between gap-3 py-2 first:pt-0"
        >
          <span class="text-sm">{{ label }}</span>
          <UFieldGroup size="sm">
            <USelect
              v-model="soundConfig[event]"
              :items="AVAILABLE_SOUNDS"
              :aria-label="`${label} sound`"
              class="w-36"
              @update:model-value="playSound(event)"
            />
            <UTooltip text="Play">
              <UButton
                icon="i-ri-play-line"
                color="neutral"
                variant="subtle"
                :aria-label="`Play the ${label} sound`"
                @click="playSound(event)"
              />
            </UTooltip>
          </UFieldGroup>
        </div>
      </div>

      <UButton
        label="Reset to defaults"
        icon="i-ri-arrow-go-back-line"
        variant="ghost"
        color="neutral"
        size="sm"
        @click="resetToDefaults"
      />
    </template>
  </div>
</template>

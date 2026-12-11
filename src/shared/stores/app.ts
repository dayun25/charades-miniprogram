import { defineStore } from 'pinia';
import { readStorage, writeStorage } from '@/shared/utils/storage';
import { getOrCreateClientId } from '@/shared/utils/id';

const APP_PREFS_KEY = 'playbox_app_prefs_v1';

export interface AppPreferences {
  soundEnabled: boolean;
  vibrateEnabled: boolean;
  nickname: string;
  avatarUrl: string;
}

const DEFAULT_PREFS: AppPreferences = {
  soundEnabled: true,
  vibrateEnabled: true,
  nickname: '我',
  avatarUrl: ''
};

export const useAppStore = defineStore('app', {
  state: () => {
    const saved = readStorage<Partial<AppPreferences>>(APP_PREFS_KEY, {});
    return {
      clientId: getOrCreateClientId(),
      soundEnabled: saved.soundEnabled ?? DEFAULT_PREFS.soundEnabled,
      vibrateEnabled: saved.vibrateEnabled ?? DEFAULT_PREFS.vibrateEnabled,
      nickname: saved.nickname || DEFAULT_PREFS.nickname,
      avatarUrl: saved.avatarUrl || DEFAULT_PREFS.avatarUrl
    };
  },
  getters: {
    hasWechatProfile(state): boolean {
      return Boolean(state.avatarUrl || (state.nickname && state.nickname !== '我'));
    }
  },
  actions: {
    persist() {
      writeStorage<AppPreferences>(APP_PREFS_KEY, {
        soundEnabled: this.soundEnabled,
        vibrateEnabled: this.vibrateEnabled,
        nickname: this.nickname,
        avatarUrl: this.avatarUrl
      });
    },
    setSoundEnabled(enabled: boolean) {
      this.soundEnabled = enabled;
      this.persist();
    },
    setVibrateEnabled(enabled: boolean) {
      this.vibrateEnabled = enabled;
      this.persist();
    },
    setNickname(name: string) {
      const clean = name.trim().slice(0, 12);
      if (!clean) return;
      this.nickname = clean;
      this.persist();
    },
    setAvatarUrl(url: string) {
      this.avatarUrl = (url || '').trim();
      this.persist();
    },
    setProfile(patch: { nickname?: string; avatarUrl?: string }) {
      if (patch.nickname !== undefined) {
        const clean = patch.nickname.trim().slice(0, 12);
        if (clean) this.nickname = clean;
      }
      if (patch.avatarUrl !== undefined) {
        this.avatarUrl = patch.avatarUrl.trim();
      }
      this.persist();
    }
  }
});

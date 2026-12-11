import { defineStore } from 'pinia';

export interface CharadesRecord {
  word: string;
  correct: boolean;
}

export interface CharadesRound {
  deckId: string;
  deckTitle: string;
  duration: number;
  records: CharadesRecord[];
}

export const useCharadesStore = defineStore('charades', {
  state: () => ({
    lastRound: null as CharadesRound | null
  }),
  actions: {
    setLastRound(round: CharadesRound) {
      this.lastRound = round;
    }
  }
});

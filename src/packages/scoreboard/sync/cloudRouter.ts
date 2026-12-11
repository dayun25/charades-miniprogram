/**
 * 跨网云同步路由器：根据配置自动切换 uniCloud（支付宝云省额度）或 MemFire / Supabase
 */

import { getCloudSyncConfig, isCloudSyncConfigured } from '@/shared/utils/cloudConfig';
import { createMemfireAdapter } from './memfire';
import { createUniCloudAdapter } from './unicloud';
import type { RoomSyncAdapter } from './types';

export function createCloudRouterAdapter(): RoomSyncAdapter {
  const unicloud = createUniCloudAdapter();
  const memfire = createMemfireAdapter();

  function pick(): RoomSyncAdapter {
    const cfg = getCloudSyncConfig();
    return cfg.provider === 'memfire' ? memfire : unicloud;
  }

  return {
    get name() {
      return pick().name;
    },
    isConfigured: () => isCloudSyncConfigured(),
    createRoom: (session) => pick().createRoom(session),
    fetchRoom: (roomCode, options) => pick().fetchRoom(roomCode, options),
    pushEvents: (roomCode, events, options) => pick().pushEvents(roomCode, events, options),
    updateRoomMeta: (roomCode, meta, options) => pick().updateRoomMeta(roomCode, meta, options),
    subscribe: (roomCode, handlers) => pick().subscribe(roomCode, handlers),
    notifyLocalActivity: () => {
      pick().notifyLocalActivity?.();
    },
    triggerManualSync: async () => {
      await pick().triggerManualSync?.();
    }
  };
}

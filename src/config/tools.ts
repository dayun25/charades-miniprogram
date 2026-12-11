/**
 * 聚玩工具箱 — 插件化工具注册表
 * 后续新增线下聚会工具只需新增分包并在此注册条目即可。
 */

export interface ToolManifest {
  id: string;
  name: string;
  tagline: string;
  description: string;
  emoji: string;
  accentColor: string;
  badge?: string;
  entryPath: string;
  orientation: 'portrait' | 'landscape' | 'both';
  enabled: boolean;
}

export const IS_CHARADES_ONLY_RELEASE =
  import.meta.env?.VITE_RELEASE_MODE === 'charades-only';

export const TOOL_REGISTRY: ToolManifest[] = [
  {
    id: 'scoreboard',
    name: '全能计分板',
    tagline: '台球 · 麻将 · 扑克 · 多人通用',
    description: '2~12人自由加减或划账记分，自动算账，支持房间码实时同步。',
    emoji: '🧮',
    accentColor: '#FFD644',
    badge: '支持联机',
    entryPath: '/packages/scoreboard/pages/lobby/index',
    orientation: 'both',
    enabled: !IS_CHARADES_ONLY_RELEASE
  },
  {
    id: 'charades',
    name: '比划词卡',
    tagline: '横屏举头顶 · 体感翻转猜词',
    description: '闭嘴纯肢体表演，低头答对、抬头跳过，内置四大主题与自定义词包。',
    emoji: '🎭',
    accentColor: '#7CC4FF',
    badge: '横屏体感',
    entryPath: '/packages/charades/pages/home/index',
    orientation: 'landscape',
    enabled: true
  }
];

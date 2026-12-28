import { PresetLayout } from './types.ts';

/**
 * Grid is 16 x 12; Furnace occupies (7,5), (8,5), (7,6), (8,6).
 * Presets place factories cleanly in the Golden Heat Zone (rings 2..5)
 * around the Furnace without overlapping (7..8, 5..6).
 */
export const PRESET_LAYOUTS: PresetLayout[] = [
  {
    id: 'starter_single',
    name: '① 初期單線 (基準驗收)',
    subtitle: '1 條 Mk1 帶 → 2 慢檔 → 1 加工 → 倉庫 + 廢渣排放',
    description:
      '對照 SPEC §5 初期單線：24 件約 6.6 分鐘、48 件約 12.6 分鐘（8 分鐘完成 14/24 件）；耗能 45 kW、信標滿載 25 kW。',
    buildings: [
      // Unload Port on left
      { type: 'unload', x: 2, y: 2, dir: 1 },
      // Single Mk1 belt to splitter
      { type: 'belt', x: 3, y: 2, dir: 1 },
      { type: 'splitter', x: 4, y: 2, dir: 1, splitterMode: 'even', prioritySide: 'front' },
      // Branch A (upper): Thawer 1
      { type: 'belt', x: 4, y: 1, dir: 1 },
      { type: 'thawer', x: 5, y: 1, dir: 1, thawMode: 'slow' },
      { type: 'belt', x: 6, y: 1, dir: 2 },
      // Branch B (straight): Thawer 2
      { type: 'thawer', x: 5, y: 2, dir: 1, thawMode: 'slow' },
      // Merge into Processor at (6,2), facing East (Product E -> Warehouse, Slag S -> Vent)
      { type: 'processor', x: 6, y: 2, dir: 1, slagSide: 'right' },
      // Product out -> Warehouse
      { type: 'belt', x: 7, y: 2, dir: 1 },
      { type: 'warehouse', x: 8, y: 2, dir: 1 },
      // Dedicated Slag belt South -> Vent (at (6,3) -> (6,4))
      { type: 'belt', x: 6, y: 3, dir: 2 },
      { type: 'vent', x: 6, y: 4, dir: 2 },
    ],
  },
  {
    id: 'bottleneck_demo',
    name: '② 瓶頸實驗場 (故意塞車)',
    subtitle: '2 慢檔 + 2 加工 + 全排放（超載降速 92.9%＋單帶塞車）',
    description:
      '故意製造兩個經典瓶頸：(A) 單條 Mk1 帶限流 6.0 件/分、(B) 全排放 70 kW > 65 kW 觸發降速（信標保底 15 kW）。試著改並聯雙帶＋分揀優先送回收機解掉！',
    buildings: [
      { type: 'unload', x: 2, y: 2, dir: 1 },
      // Single Mk1 belt bottleneck!
      { type: 'belt', x: 3, y: 2, dir: 1 },
      { type: 'splitter', x: 4, y: 2, dir: 1, splitterMode: 'even', prioritySide: 'front' },
      // 2 Slow Thawers (try toggling one to Fast or adding a 3rd + 2nd belt!)
      { type: 'belt', x: 4, y: 1, dir: 1 },
      { type: 'thawer', x: 5, y: 1, dir: 1, thawMode: 'slow' },
      { type: 'belt', x: 6, y: 1, dir: 1 },
      { type: 'processor', x: 7, y: 1, dir: 1, slagSide: 'right' },
      { type: 'belt', x: 8, y: 1, dir: 1 },
      { type: 'belt', x: 9, y: 1, dir: 2 },

      { type: 'belt', x: 4, y: 3, dir: 1 },
      { type: 'thawer', x: 5, y: 3, dir: 1, thawMode: 'slow' },
      { type: 'belt', x: 6, y: 3, dir: 1 },
      { type: 'processor', x: 7, y: 3, dir: 1, slagSide: 'left' },
      { type: 'belt', x: 8, y: 3, dir: 1 },
      { type: 'belt', x: 9, y: 3, dir: 0 },

      // Shared Warehouse
      { type: 'warehouse', x: 9, y: 2, dir: 1 },

      // Both processors dump slag into row y=2 -> single Vent (causes 70kW thermal overload!)
      { type: 'belt', x: 7, y: 2, dir: 1 },
      { type: 'vent', x: 8, y: 2, dir: 1 },
    ],
  },
  {
    id: 'advanced_parallel',
    name: '③ 進階並聯 3:2 (優化解)',
    subtitle: '2 條 Mk1 帶 → 3 慢檔 → 2 加工 + 優先分揀回收/排放',
    description:
      '對照 SPEC §5 進階並聯：24 件約 4.0 分鐘清完！優先分揀把 3.0 廢渣送回收機（淨 -6 kW），溢出 1.0 送排放（+2.5 kW），信標回到 23.5–25 kW。',
    buildings: [
      // Unload at (2,2) feeds 3 balanced Mk1 belt branches (North, East, South) -> 3 Slow Thawers (8/8/8 split!)
      { type: 'unload', x: 2, y: 2, dir: 1 },

      // Branch 1 (North): (2,1) -> Thawer 1 (3,1) -> belts -> Processor 1 (7,1)
      { type: 'belt', x: 2, y: 1, dir: 1 },
      { type: 'thawer', x: 3, y: 1, dir: 1, thawMode: 'slow' },
      { type: 'belt', x: 4, y: 1, dir: 1 },
      { type: 'belt', x: 5, y: 1, dir: 1 },
      { type: 'belt', x: 6, y: 1, dir: 1 },

      // Branch 2 (East): (3,2) -> Thawer 2 (4,2) -> belts -> Even Splitter (7,2) -> Proc 1 (7,1) & Proc 2 (7,3)
      { type: 'belt', x: 3, y: 2, dir: 1 },
      { type: 'thawer', x: 4, y: 2, dir: 1, thawMode: 'slow' },
      { type: 'belt', x: 5, y: 2, dir: 1 },
      { type: 'belt', x: 6, y: 2, dir: 1 },

      // Branch 3 (South): (2,3) -> Thawer 3 (3,3) -> belts -> Processor 2 (7,3)
      { type: 'belt', x: 2, y: 3, dir: 1 },
      { type: 'thawer', x: 3, y: 3, dir: 1, thawMode: 'slow' },
      { type: 'belt', x: 4, y: 3, dir: 1 },
      { type: 'belt', x: 5, y: 3, dir: 1 },
      { type: 'belt', x: 6, y: 3, dir: 1 },

      // Middle Thawer 2 splits evenly (4 + 4) to Processor 1 (7,1) & Processor 2 (7,3) -> 12 + 12!
      { type: 'splitter', x: 7, y: 2, dir: 1, splitterMode: 'even', prioritySide: 'left' },
      { type: 'processor', x: 7, y: 1, dir: 1, slagSide: 'left' }, // Product E (8,1), Slag N (7,0)
      { type: 'processor', x: 7, y: 3, dir: 1, slagSide: 'right' }, // Product E (8,3), Slag S (7,4)

      // Products converge to Warehouse at (9,2)
      { type: 'belt', x: 8, y: 1, dir: 1 },
      { type: 'belt', x: 9, y: 1, dir: 2 },
      { type: 'belt', x: 8, y: 3, dir: 1 },
      { type: 'belt', x: 9, y: 3, dir: 0 },
      { type: 'warehouse', x: 9, y: 2, dir: 1 },

      // Dedicated Slag belts -> Priority Splitter (11,3): Priority Front = Recycler (12,3), Overflow Right = Vent (11,4)
      { type: 'belt', x: 7, y: 0, dir: 1 },
      { type: 'belt', x: 8, y: 0, dir: 1 },
      { type: 'belt', x: 9, y: 0, dir: 1 },
      { type: 'belt', x: 10, y: 0, dir: 2 },
      { type: 'belt', x: 10, y: 1, dir: 2 },
      { type: 'belt', x: 10, y: 2, dir: 2 },

      { type: 'belt', x: 7, y: 4, dir: 1 },
      { type: 'belt', x: 8, y: 4, dir: 1 },
      { type: 'belt', x: 9, y: 4, dir: 1 },
      { type: 'belt', x: 10, y: 4, dir: 0 },

      { type: 'belt', x: 10, y: 3, dir: 1 },
      { type: 'splitter', x: 11, y: 3, dir: 1, splitterMode: 'priority', prioritySide: 'front' },
      { type: 'recycler', x: 12, y: 3, dir: 1 },
      { type: 'vent', x: 11, y: 4, dir: 2 },
    ],
  },
  {
    id: 'clean_sandbox',
    name: '④ 空白基地 (自由規劃)',
    subtitle: '僅保留爐火＋可搬移卸貨口與倉庫口',
    description: '從零開始拉輸送帶、設計解凍與回收閉環。卸貨口與倉庫口皆可按 M 無損移動，爐火固定於中央。',
    buildings: [
      { type: 'unload', x: 2, y: 5, dir: 1 },
      { type: 'warehouse', x: 13, y: 5, dir: 1 },
    ],
  },
];

export type Dir = 'down' | 'left' | 'right' | 'up';
export interface Line { speaker: string; text: string }
export interface Look { [k: string]: string | boolean }
export interface Character { id: string; name: string; role: string; look?: Look }
export interface Chapter { id: string; period: string; title: string; goal: string }
export interface Item { id: string; name: string; icon: string; desc: string }
export interface AlbumImage { id: string; theme: string; title: string; caption: string; src?: string }
export interface Exit { id: string; zone: string; to: string; spawn: string; label?: string; requires?: string; lockedText?: string }
export interface Interactable {
  id: string; kind: 'npc' | 'object'; anchor: string; character?: string; sprite?: string; label?: string;
  before?: Line[]; idle?: Line[]; trigger?: Line[]; action?: 'album' | 'ending'; replay?: string;
}
export interface SceneDef { id: string; name: string; layout: string; music?: string; exits: Exit[]; interactables: Interactable[] }
export interface Trigger { type: 'interact' | 'interact_all' | 'enter' | 'minigame' | 'album'; target?: string; targets?: string[]; via?: string }
export interface VisualAction { type: 'handoff' | 'walk_together' | 'keepsake'; actor?: string; target?: string; prop?: string; destinationAnchor?: string; durationMs?: number }
export interface Step { id: string; chapter: string; scene: string; title: string; hint?: string; trigger: Trigger; visualAction?: VisualAction; requires?: string[]; lines?: Line[]; done?: Line[]; reward?: string[] }
export interface PuzzleDef { type: 'picture_swap'; title: string; image: string; cols: number; rows: number; help: string; success: string }
export interface WheelDef { type: 'fortune_spin'; title: string; spins: number; prizes: string[]; help: string }
export interface EndingScene { bg: string; layers: string[]; caption: string }
export interface Story {
  schemaVersion: number; id: string; title: string; subtitle: string; language: string; player: string;
  start: { scene: string; spawn: string }; credits?: string;
  characters: Character[]; chapters: Chapter[]; items: Item[];
  album: { slots: number; images: AlbumImage[] };
  scenes: SceneDef[]; steps: Step[];
  minigames: Record<string, PuzzleDef | WheelDef>;
  ending: { letterTo: string; letterFrom: string; letter: string; scenes: EndingScene[]; finale: string; afterEnding: string[] };
}
export interface PlacedProp { key: string; x: number; y: number; depth: number; w: number; h: number }
export interface LayoutData {
  id: string; w: number; h: number; bg: string; solid: string[]; props: PlacedProp[];
  anchors: Record<string, [number, number]>; spawns: Record<string, [number, number, Dir]>;
  exits: Record<string, { rect: [number, number, number, number]; arrow: Dir }>; mood: string;
}
export interface World {
  tile: number;
  layouts: Record<string, LayoutData>;
  props: Record<string, { file: string; w: number; h: number; footprint: [number, number, number, number] }>;
  characters: Record<string, { sheet: string; portrait: string; frameW: number; frameH: number }>;
  album: Record<string, { file: string; pixel: boolean }>;
  ending: Record<string, { file: string; w: number; h: number }>;
  items: Record<string, string>;
  audio: { theme: string; ending: string; sfx: Record<string, string> };
  ui: Record<string, string>;
}
export interface BuildMeta { storyId: string; inputHash: string; artifactId: string; builtAt: string }

import type { Story } from './types';

/** Replace {characterId} tokens with display names from the story (so a rename touches one field).
 *  {lb} / {rb} are reserved escape tokens for a literal "{" / "}" (gift compiler escapes user text with them),
 *  replaced in the same single pass so user text can never form a character token. */
export function fmt(story: Story, s: string): string {
  return s.replace(/\{([a-z0-9_]+)\}/gi, (m, id) => (id === 'lb' ? '{' : id === 'rb' ? '}' : story.characters.find((c) => c.id === id)?.name ?? m));
}
export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}
export const pad2 = (n: number) => String(n).padStart(2, '0');

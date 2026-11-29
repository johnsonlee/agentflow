/** App UI choices; these values are not claimed to match Education's native presets. */
export const CHAT_TEXT_SIZES = [13, 16, 20, 24] as const;
export type ChatTextSize = typeof CHAT_TEXT_SIZES[number];
export const CHAT_TEXT_SIZE_KEY = 'craft.ui.chat-text.v1';
export interface ChatPreferenceStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}
export type ChatStorage = () => ChatPreferenceStorage;
export function isChatTextSize(value: unknown): value is ChatTextSize {
  return typeof value === 'number' && CHAT_TEXT_SIZES.some(size => size === value);
}
export function readChatTextSize(storage: ChatStorage): ChatTextSize {
  try {
    const raw = storage().getItem(CHAT_TEXT_SIZE_KEY);
    if (raw === null) return 13;
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return 13;
    const record = value as Record<string, unknown>;
    return Object.keys(record).length === 2 && record.version === 1 && isChatTextSize(record.size) ? record.size : 13;
  } catch { return 13; }
}
/** Failure never rolls back an in-session preference or touches a world save. */
export function writeChatTextSize(storage: ChatStorage, size: ChatTextSize): boolean {
  if (!isChatTextSize(size)) return false;
  try {
    storage().setItem(CHAT_TEXT_SIZE_KEY, JSON.stringify({version: 1, size}));
    return true;
  } catch { return false; }
}

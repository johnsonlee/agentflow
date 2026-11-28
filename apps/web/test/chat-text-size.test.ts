import {expect, it} from 'vitest';
import {CHAT_TEXT_SIZE_KEY, readChatTextSize, writeChatTextSize, type ChatPreferenceStorage} from '../src/ui/chat-text-size';

function memory(raw: string | null = null) {
  const data = new Map<string,string>(); if (raw !== null) data.set(CHAT_TEXT_SIZE_KEY, raw);
  const writes: string[] = [];
  const storage: ChatPreferenceStorage = {getItem: key => data.get(key) ?? null, setItem: (key, value) => {writes.push(key); data.set(key,value);}};
  return {data, writes, storage: () => storage};
}
it('roundtrips UI size while preserving an unrelated world save and metadata', () => {
  const m=memory(); m.data.set('craft.save.v1','{"book":{"pages":["Keep"]},"damage":37}');
  for (const size of [24,16,20,13] as const) {
    expect(writeChatTextSize(m.storage,size)).toBe(true);
    expect(readChatTextSize(m.storage)).toBe(size);
  }
  expect(m.writes).toEqual(Array(4).fill(CHAT_TEXT_SIZE_KEY));
  expect(m.data.get('craft.save.v1')).toBe('{"book":{"pages":["Keep"]},"damage":37}');
});
it('defaults without writes for malformed, unsupported and ambiguous persisted preferences', () => {
  for (const raw of [null,'{','null','[]','24','{"version":2,"size":24}','{"version":1,"size":"24"}','{"version":1,"size":17}','{"version":1,"size":24,"extra":true}','{"size":24}']) {
    const m=memory(raw); expect(readChatTextSize(m.storage)).toBe(13); expect(m.writes).toEqual([]);
  }
});
it('handles platform storage access denial as well as operation denial', () => {
  const denied=()=>{throw new Error('SecurityError');};
  expect(readChatTextSize(denied)).toBe(13); expect(writeChatTextSize(denied,24)).toBe(false);
  const operations=()=>({getItem:()=>{throw new Error('read denied');},setItem:()=>{throw new Error('quota');}});
  expect(readChatTextSize(operations)).toBe(13);expect(writeChatTextSize(operations,24)).toBe(false);
});

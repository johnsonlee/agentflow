import {expect,it} from 'vitest';
import {RecentChat} from '../src/ui/recent-chat';

it('retains eight safe text records in order with immutable detached snapshots',()=>{
  const source=new RecentChat();source.append('<img onerror=attack> 相片 👩‍🔬');
  const old=source.snapshot();for(let i=1;i<=9;i++)source.append(`message ${i}`);
  expect(old.map(message=>message.text)).toEqual(['<img onerror=attack> 相片 👩‍🔬']);
  expect(source.snapshot().map(message=>message.text)).toEqual(Array.from({length:8},(_,i)=>`message ${i+2}`));
  expect(new Set(source.snapshot().map(message=>message.id)).size).toBe(8);
  expect(Object.isFrozen(old)).toBe(true);expect(Object.isFrozen(old[0])).toBe(true);
});
it('separates initial hydration from notifications and unsubscribe is idempotent',()=>{
  const source=new RecentChat();source.append('welcome before reader');const observed:string[][]=[];
  const stop=source.subscribe(messages=>observed.push(messages.map(message=>message.text)));
  expect(observed).toEqual([]);expect(source.snapshot()[0].text).toBe('welcome before reader');
  source.append('after reader');stop();stop();source.append('closed subscriber');
  expect(observed).toEqual([['welcome before reader','after reader']]);
});
it('isolates exceptions and bounds reentrant delivery without losing bounded source state',()=>{
  const source=new RecentChat();let calls=0;const later:string[][]=[];
  source.subscribe(()=>{throw Error('observer');});source.subscribe(()=>{calls++;source.append('nested');});
  source.subscribe(messages=>later.push(messages.map(message=>message.text)));source.append('outer');
  expect(calls).toBe(1);expect(source.observerErrors).toBe(1);expect(later).toEqual([['outer','nested']]);
  expect(source.snapshot().map(message=>message.text)).toEqual(['outer','nested']);
  source.append('next');expect(calls).toBe(2);expect(source.observerErrors).toBe(2);
});
it('new subscribers wait for a new delivery; removed and disposed subscribers never run',()=>{
  const source=new RecentChat();let removedCalls=0,addedCalls=0;
  let remove=()=>{};const added=()=>{addedCalls++;};
  source.subscribe(()=>{remove();source.subscribe(added);});remove=source.subscribe(()=>{removedCalls++;});
  source.append('one');expect(removedCalls).toBe(0);expect(addedCalls).toBe(0);
  source.append('two');expect(addedCalls).toBe(1);
  source.subscribe(()=>source.dispose());source.subscribe(()=>{throw Error('must not run');});source.append('dispose');
  expect(source.snapshot()).toEqual([]);expect(source.observerErrors).toBe(0);
  source.dispose();source.append('late');source.subscribe(()=>{throw Error('late');});expect(source.snapshot()).toEqual([]);
  const next=new RecentChat();expect(next.snapshot()).toEqual([]);next.append('new session');expect(next.snapshot()[0].text).toBe('new session');
});

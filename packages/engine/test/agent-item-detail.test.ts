import { expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  createAgent, readOwnedAgentItemDetail, readOwnedAgentItemCount, readOwnedAgentItemSpace,
  isAgentItemDetailId, CODE_ITEM_CHOICES, blockId, stackId, compileAgentText,
  ProgramRunner, startProgram, validateProgram, loadPrograms, runAgentCommand, World,
  parseSave, serializeSave, inspectWorldSaveImport, emptyCodeWorkspace,
  type CodeBlock, type CodeProgram, type ItemStack,
} from '../src';
import { reserveInventoryMutation, isInventoryBusy } from '../src/ownership/inventory-lease';
import { DIMENSION_WORLD_KEYS } from '../src/persistence/dimension-world';
const stone = stackId('stone'), dirt = stackId('dirt');
const turn = (side: 'left'|'right'): CodeBlock => ({type:'command',cmd:{op:'turn',side}});
const branch = (slot=4,equals=stone): CodeBlock => ({type:'if-item-detail',slot,equals,then:[turn('left')],else:[turn('right')]});
const program = (blocks:CodeBlock[]=[branch()]):CodeProgram => ({name:'Cargo identity',trigger:{type:'run'},blocks});
function owned() {
  const a=createAgent(0,80,0);a.selected=26;
  a.slots[4]={id:stone,count:5};a.slots[8]={id:stackId('iron_pickaxe'),count:1,damage:37};
  a.slots[26]={id:stackId('written_book'),count:1,book:{title:'Kept',author:'A',pages:['agent.getItemDetail(5); ordinary text Ω']}};
  return a;
}
const readRunner=(p:CodeProgram,a=owned()) => new ProgramRunner(p,undefined,undefined,undefined,
  s=>readOwnedAgentItemCount(a,s),s=>readOwnedAgentItemSpace(a,s),s=>readOwnedAgentItemDetail(a,s));
it('equal counts with different identities choose different branches; query returns no editable metadata',()=>{
  for(const [id,side]of[[stone,'left'],[dirt,'right']]as const){const a=owned();a.slots[4]={id,count:5};const before=structuredClone(a),slots=a.slots;
    expect(readRunner(program(),a).next()).toEqual({op:'turn',side});expect(a).toEqual(before);expect(a.slots).toBe(slots);}
});
const metadataCases: ReadonlyArray<readonly [string, ItemStack]> = [['tool',{id:stackId('iron_pickaxe'),count:1,damage:37}],['armor',{id:stackId('chainmail_chestplate'),count:1,damage:137}],['book',{id:stackId('written_book'),count:1,book:{title:'Kept',author:'A',pages:['Inert']}}]];
for(const [name,stack]of metadataCases)
it(`canonical ${name} identity ignores valid metadata but retains exact whole owner`,()=>{const a=owned();a.slots[4]=structuredClone(stack);const before=structuredClone(a);expect(readOwnedAgentItemDetail(a,4)).toBe(stack.id);expect(a).toEqual(before);});
it('all 27 slots distinguish valid empty0 from occupied identity, independent of selected slot and without a lease',()=>{
 const a=createAgent(0,80,0);a.selected=26;
 for(let i=0;i<27;i++){expect(readOwnedAgentItemDetail(a,i,()=>{expect(isInventoryBusy(a)).toBe(false);return true;})).toBe(0);a.slots[i]={id:dirt,count:1};expect(readOwnedAgentItemDetail(a,i)).toBe(dirt);a.slots[i]=null;}
 expect(a.selected).toBe(26);
});
for(const slot of[-1,27,.5,NaN,Infinity])it(`invalid slot ${slot} unavailable rather than empty`,()=>expect(readOwnedAgentItemDetail(owned(),slot)).toBeUndefined());
it('catalogue domain includes canonical extended blocks/items but excludes hidden state and unknown IDs',()=>{
 expect(isAgentItemDetailId(0)).toBe(true);expect(isAgentItemDetailId(blockId('hardened_red_stained_glass'))).toBe(true);
 expect(isAgentItemDetailId(stackId('chainmail_chestplate'))).toBe(true);expect(isAgentItemDetailId(blockId('lever_on'))).toBe(false);
 expect(isAgentItemDetailId(100000)).toBe(false);expect(isAgentItemDetailId('3')).toBe(false);
 expect(new Set(CODE_ITEM_CHOICES.map(c=>c.id)).size).toBe(CODE_ITEM_CHOICES.length);
 expect(CODE_ITEM_CHOICES.some(c=>c.name==='written_book')).toBe(true);expect(CODE_ITEM_CHOICES.some(c=>c.id===0||c.id===blockId('lever_on'))).toBe(false);
});
it('real lease refuses without reading lifecycle or cancelling its owner; read resumes only after cancellation',()=>{
 const a=owned(),lease=reserveInventoryMutation(a)!,valid=vi.fn(()=>true),before=structuredClone(a);
 expect(readOwnedAgentItemDetail(a,4,valid)).toBeUndefined();expect(valid).not.toHaveBeenCalled();expect(lease.valid()).toBe(true);expect(a).toEqual(before);
 lease.cancel();expect(readOwnedAgentItemDetail(a,4)).toBe(stone);
});
for(const fault of['unregistered','array-replaced','unknown','noncanonical','bad-wear','extra-metadata','sparse','aliased','array-extra','stack-getter','book-getter','slots-getter','array-prototype','selected','agent-getter']as const)
it(`whole cargo ${fault} refuses, getters are never invoked`,()=>{
 const a=owned();let reads=0;const getter={get(){reads++;return 5;},enumerable:true};
 if(fault==='unregistered'){expect(readOwnedAgentItemDetail(structuredClone(a),4)).toBeUndefined();return;}
 if(fault==='array-replaced')a.slots=[...a.slots];if(fault==='unknown')a.slots[0]={id:100000,count:1};
 if(fault==='noncanonical')a.slots[0]={id:blockId('lever_on'),count:1};if(fault==='bad-wear')a.slots[8]!.damage=999999;
 if(fault==='extra-metadata')Object.assign(a.slots[4]!,{unexpected:1});if(fault==='sparse')delete a.slots[0];
 if(fault==='aliased')a.slots[0]=a.slots[4];if(fault==='array-extra')Object.assign(a.slots,{unexpected:1});
 if(fault==='stack-getter')Object.defineProperty(a.slots[4]!,'id',getter);if(fault==='book-getter')Object.defineProperty(a.slots[26]!.book!,'pages',getter);
 if(fault==='slots-getter')Object.defineProperty(a,'slots',getter);if(fault==='array-prototype')Object.setPrototypeOf(a.slots,null);
 if(fault==='selected')a.selected=27;if(fault==='agent-getter')Object.defineProperty(a,'x',getter);
 expect(readOwnedAgentItemDetail(a,4)).toBeUndefined();expect(reads).toBe(0);
});
for(const fault of['false','truthy','throw','cargo','pose','array','lease','descriptor']as const)
it(`lifecycle ${fault} cannot return stale identity or repair external mutation`,()=>{
 const a=owned();let lease:ReturnType<typeof reserveInventoryMutation>;
 const valid=()=>{if(fault==='throw')throw Error('stale');if(fault==='cargo')a.slots[4]={id:dirt,count:5};if(fault==='pose')a.x=1;
 if(fault==='array')a.slots=[...a.slots];if(fault==='lease')lease=reserveInventoryMutation(a);if(fault==='descriptor')Object.defineProperty(a,'y',{get(){throw Error('unreadable');}});
 return fault==='truthy'?'yes':fault!=='false';};
 // Runtime adversarial return type: the public API is boolean, but only actual true may admit a new detail result.
 expect(readOwnedAgentItemDetail(a,4,valid as unknown as ()=>boolean)).toBeUndefined();
 if(fault==='cargo')expect(a.slots[4]).toEqual({id:dirt,count:5});if(fault==='lease'){expect(lease!.valid()).toBe(true);lease!.cancel();}
});
it('count legacy truthiness and space exact-true rules remain unchanged',()=>{
 const a=owned(),truthy=(()=>'yes')as unknown as ()=>boolean;
 expect(readOwnedAgentItemCount(a,4,truthy)).toBe(5);expect(readOwnedAgentItemSpace(a,4,truthy)).toBeUndefined();expect(readOwnedAgentItemDetail(a,4,truthy)).toBeUndefined();
});
for(const language of['javascript','python']as const)for(const slot of[1,27])for(const id of[0,stone,stackId('written_book')])
it(`${language} identity equality slot${slot}/id${id} becomes the same typed Blocks node`,()=>{
 const source=language==='javascript'?`if (agent.getItemDetail(${slot}) === ${id}) { agent.turn(LEFT_TURN); } else { agent.turn(RIGHT_TURN); }`:`if agent.get_item_detail(${slot}) == ${id}:\n    agent.turn(TurnDirection.LEFT)\nelse:\n    agent.turn(TurnDirection.RIGHT)`;
 const result=compileAgentText(source,language);expect(result.ok).toBe(true);if(result.ok)expect(result.program.blocks).toEqual([branch(slot-1,id)]);
});
for(const expression of['agent.getItemDetail(0) === 0','agent.getItemDetail(28) === 0','agent.getItemDetail(1) == 0','agent.getItemDetail(1) === 100000','agent.getItemDetail(1) === -1','agent.getItemDetail(1) === 1.5','agent.getItemDetail(1) === 0 + 1','agent.getItemDetail(1,2) === 0'])
it(`invalid equality ${expression} refuses the entire program`,()=>{const result=compileAgentText(`agent.turn(LEFT_TURN); if (${expression}) { agent.turn(RIGHT_TURN); }`,'javascript');expect(result.ok).toBe(false);expect(result).not.toHaveProperty('program');});
it('assignments, standalone return queries, unsupported tails and hidden-state equality are not partially compiled',()=>{
 for(const source of['const id = agent.getItemDetail(1);','agent.getItemDetail(1);',`if (agent.getItemDetail(1) === ${blockId('lever_on')}) { agent.turn(LEFT_TURN); }`,'agent.turn(LEFT_TURN); eval("x");'])expect(compileAgentText(source,'javascript').ok).toBe(false);
});
it('descriptor/extra-field/domain validation rejects malformed nodes before any callback, retaining old variants',()=>{
 let reads=0;const b=branch();for(const bad of[{...b,extra:true},{...b,[Symbol('x')]:1},{...b,equals:100000},{...b,equals:blockId('lever_on')},{...b,slot:27},{...b,equals:NaN},Object.assign(Object.create({equals:stone}),{type:'if-item-detail',slot:4,then:[],else:[]}),Object.defineProperty({...b},'equals',{get(){reads++;return stone;}}),Object.defineProperty({...b},'equals',{value:stone,enumerable:false})]){
 const cb=vi.fn(()=>stone),p:unknown={name:'Bad',trigger:{type:'run'},blocks:[{type:'repeat',times:1,body:[bad]}]};expect(validateProgram(p).length).toBeGreaterThan(0);expect(startProgram(p,undefined,undefined,undefined,undefined,undefined,cb)).toHaveProperty('error');expect(cb).not.toHaveBeenCalled();}
 expect(reads).toBe(0);expect(validateProgram(program([{type:'if-item-count',slot:4,equals:5,then:[],else:[]},{type:'if-item-space',slot:4,equals:59,then:[],else:[]},{type:'if',dir:'forward',then:[],else:[]},{type:'command',cmd:{op:'interact',dir:'forward'}}]))).toEqual([]);
});
it('real transfer executes before identity/count/space sibling callbacks, with exact cargo and no construction reads',()=>{
 const a=owned(),detail=vi.fn(s=>readOwnedAgentItemDetail(a,s));const p=program([{type:'command',cmd:{op:'transfer',quantity:5,sourceSlot:4,destinationSlot:0}},branch(4,0),branch(0,stone),{type:'if-item-count',slot:0,equals:5,then:[turn('right')],else:[]},{type:'if-item-space',slot:0,equals:59,then:[turn('left')],else:[]}]);
 const r=new ProgramRunner(p,undefined,undefined,undefined,s=>readOwnedAgentItemCount(a,s),s=>readOwnedAgentItemSpace(a,s),detail);expect(detail).not.toHaveBeenCalled();expect(runAgentCommand(new World(7),a,r.next()!).ok).toBe(true);
 expect(r.next()).toEqual({op:'turn',side:'left'});expect(r.next()).toEqual({op:'turn',side:'left'});expect(r.next()).toEqual({op:'turn',side:'right'});expect(r.next()).toEqual({op:'turn',side:'left'});expect(a.slots[0]).toEqual({id:stone,count:5});expect(a.slots[4]).toBeNull();
});
for(const value of[undefined,NaN,-1,.5,100000,blockId('lever_on')])it(`unavailable or forged result ${value} stops rather than selecting empty or false branch`,()=>{
 const r=new ProgramRunner(program([branch(0,0)]),undefined,undefined,undefined,undefined,undefined,()=>value);expect(r.next()).toBeNull();expect(r.error).toContain('detail unavailable');
});
it('missing/throwing callbacks, reentrant Stop and step limit never execute either branch',()=>{
 for(const cb of[undefined,()=>{throw Error('no read');}]){const r=new ProgramRunner(program(),undefined,undefined,undefined,undefined,undefined,cb);expect(r.next()).toBeNull();expect(r.error).toContain('detail unavailable');}
 let r:ProgramRunner;r=new ProgramRunner(program(),undefined,undefined,undefined,undefined,undefined,()=>{r.stop();return stone;});expect(r.next()).toBeNull();expect(r.stopped).toBe(true);
 const query=vi.fn(()=>0),p=program([{type:'repeat',times:100,body:[{type:'if-item-detail',slot:0,equals:0,then:[],else:[]}]}]),bounded=new ProgramRunner(p,3,undefined,undefined,undefined,undefined,query);expect(bounded.next()).toBeNull();expect(bounded.error).toContain('steps');
 const stopped=new ProgramRunner(program(),undefined,undefined,undefined,undefined,undefined,query);stopped.stop();query.mockClear();expect(stopped.next()).toBeNull();expect(query).not.toHaveBeenCalled();
});
for(const active of['overworld','nether']as const)it(`strict complete save/import/cold ${active} keeps new and old programs, inactive source and owned metadata without replay`,()=>{
 const origin=JSON.parse(readFileSync(new URL('./fixtures/world-save-import-v1.json',import.meta.url),'utf8'));const world=Object.fromEntries(DIMENSION_WORLD_KEYS.filter(k=>Object.hasOwn(origin,k)).map(k=>[k,structuredClone(origin[k])])),nether={...structuredClone(world),generatorVersion:1};
 const old:CodeProgram={name:'Old',trigger:{type:'chat',command:'old'},blocks:[{type:'command',cmd:{op:'interact',dir:'forward'}},{type:'if-item-count',slot:4,equals:5,then:[],else:[]},{type:'if-item-space',slot:4,equals:59,then:[],else:[]}]};
 const raw={...origin,...(active==='nether'?nether:{}),agent:owned(),programs:[old,program()],codeWorkspace:emptyCodeWorkspace(),dimensions:{version:1,active,inactive:{[active==='overworld'?'nether':'overworld']:active==='overworld'?nether:world},links:[]}};
 raw.codeWorkspace.drafts.javascript={source:`if (agent.getItemDetail(5) === ${stone}) { agent.turn(LEFT_TURN); }`,name:'Identity'};
 const original=structuredClone(raw);const text=JSON.stringify(raw);expect(inspectWorldSaveImport(new TextEncoder().encode(text)).raw).toBe(text);const cold=parseSave(text);expect(cold.programs).toEqual(raw.programs);expect(cold.agent).toEqual(raw.agent);expect(cold.dimensions).toEqual(raw.dimensions);expect(cold.codeWorkspace).toEqual(raw.codeWorkspace);expect(loadPrograms(cold.programs).errors).toEqual([]);
 const again=parseSave(serializeSave(cold));expect(again.programs).toEqual(raw.programs);expect(again.agent).toEqual(raw.agent);expect(raw).toEqual(original);
 const bad=JSON.parse(serializeSave(cold));bad.programs[1].blocks[0].equals=100000;expect(()=>inspectWorldSaveImport(new TextEncoder().encode(JSON.stringify(bad)))).toThrow(/saved programs/);expect(loadPrograms([old]).programs).toEqual([old]);
});

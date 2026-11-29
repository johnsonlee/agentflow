import {expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {METAL_RECYCLING_RECIPES,smeltResult,reduceMaterial,readChestStack,ITEMS,BLOCKS,RECIPES,Inventory,SingleChest,World,WorldDrops,armorOf,armorPoints,applyArmorDamage,durabilityOf,stackId,blockId,isKnownId,isBlockNamespace,parseSave,serializeSave,inspectWorldSaveImport,createAgent,giveAgent,captureDimensionWorld,replaceDimensionWorld,reserveInventoryMutation,PlayerDeathTransfer,type ItemStack,type SaveData,type PlayerDeathState} from '../src';
const base=JSON.parse(readFileSync(new URL('./fixtures/chainmail-base-590.json',import.meta.url),'utf8'));
const piece=(damage=0):ItemStack=>({id:stackId('chainmail_chestplate'),count:1,...(damage?{damage}:{})});
it('appends one surveyed item after all606 exact specs with no block/crafting identity alias and one explicit Furnace recycling mapping',()=>{
 expect(ITEMS.slice(0,606)).toEqual(base.items);expect(BLOCKS.map(({id,name})=>({id,name}))).toEqual(base.blocks);expect(ITEMS).toHaveLength(607);
 expect(piece()).toEqual({id:862,count:1});expect(isKnownId(862)).toBe(true);expect(isBlockNamespace(862)).toBe(false);
 expect(armorOf(862)).toEqual({slot:'chest',material:'chainmail',points:5,durability:240});expect(durabilityOf(862)).toBe(240);
 expect(ITEMS.filter(item=>item.armor)).toHaveLength(17);expect(ITEMS.filter(item=>item.name.startsWith('chainmail_')).map(item=>item.name)).toEqual(['chainmail_chestplate']);
 expect(RECIPES.filter(recipe=>recipe.result[0].startsWith('chainmail_'))).toEqual([]);expect(METAL_RECYCLING_RECIPES.chainmail_chestplate).toBe("iron_nugget");expect(smeltResult(862)).toBe(856);expect(reduceMaterial(862)).toBeNull();
});
it('reuses atomic worn swaps/fullbag refusal and the existing inventory lease without owner loss',()=>{
 const inv=new Inventory();const old={id:stackId('iron_chestplate'),count:1,damage:19};inv.swapEquipment('chest',old);
 const valid=piece(37),before=inv.toJSON();for(const bad of[{...valid,count:2},{...valid,damage:-1},{...valid,damage:240},{...valid,damage:.5}]){expect(inv.swapEquipment('chest',bad)).toEqual({ok:false,stack:bad});expect(inv.toJSON()).toEqual(before);}
 expect(inv.swapEquipment('head',valid)).toEqual({ok:false,stack:valid});expect(inv.toJSON()).toEqual(before);
 const lease=reserveInventoryMutation(inv)!;expect(lease).not.toBeNull();expect(inv.swapEquipment('chest',valid).ok).toBe(false);expect(inv.equipFromSlot(0)).toBe(false);expect(inv.unequip('chest')).toBe(false);expect(inv.toJSON()).toEqual(before);lease.cancel();
 for(let i=0;i<36;i++)inv.slots[i]={id:blockId('stone'),count:64};inv.slots[35]=valid;expect(inv.equipFromSlot(35)).toBe(true);expect(inv.equipment.chest).toEqual(valid);expect(inv.slots[35]).toEqual(old);expect(inv.unequip('chest')).toBe(false);expect(inv.equipment.chest).toEqual(valid);
 inv.slots[34]=null;expect(inv.unequip('chest')).toBe(true);expect(inv.slots[34]).toEqual(valid);expect(inv.equipment.chest).toBeNull();
});
it('applies current app eligible hit/wear, final-hit protection and unchanged bypass/invalid damage semantics',()=>{
 const inv=new Inventory();inv.swapEquipment('chest',piece());expect(armorPoints(inv)).toBe(5);expect(applyArmorDamage(inv,10,'melee')).toBeCloseTo(8);expect(inv.equipment.chest).toEqual(piece(2));expect(applyArmorDamage(inv,4,'blaze')).toBeCloseTo(3.2);expect(inv.equipment.chest).toEqual(piece(3));
 const before=inv.toJSON();for(const kind of['fall','starvation','void','fire','lava']as const)expect(applyArmorDamage(inv,4,kind)).toBe(4);for(const bad of[NaN,Infinity,-1,0])expect(applyArmorDamage(inv,bad)).toBe(0);expect(inv.toJSON()).toEqual(before);
 inv.swapEquipment('chest',piece(239));expect(applyArmorDamage(inv,3)).toBeCloseTo(2.4);expect(inv.equipment.chest).toBeNull();expect(applyArmorDamage(inv,3)).toBe(3);
 inv.equipment.chest=piece(240);expect(armorPoints(inv)).toBe(0);expect(applyArmorDamage(inv,3)).toBe(3);
});
it('preserves worn metadata across strict save/import, pending, Agent, Chest, ground and inactive realm copies',()=>{
 const template:SaveData=JSON.parse(readFileSync(new URL('./fixtures/world-save-import-v1.json',import.meta.url),'utf8'));
 const inv=new Inventory();inv.slots[0]=piece(11);inv.swapEquipment('chest',piece(23));const agent=createAgent(8,90,8);expect(giveAgent(agent,piece(31))).toBe(0);const chest=new SingleChest();expect(chest.replace(26,piece(41)).ok).toBe(true);const world=new World(17,3);world.importEdits(template.edits,template.composters);world.setBlock(7,90,7,203);const drops=new WorldDrops(world);expect(drops.planSpawnBatch([piece(51)],{x:7,y:91,z:7})!.commit()).toBe(true);
 // Start from the retained genuine UI export so strict import validates a complete DTO, not a sparse model save.
 const dto:SaveData={...template,version:1,name:'Chainmail owners',seed:17,generatorVersion:3,mode:'survival',timeOfDay:0,player:{position:{x:6,y:90,z:6},yaw:0,pitch:0,flying:false},inventory:inv.toJSON(),inventoryPending:[piece(17)],agent,chests:[{x:7,y:90,z:7,state:chest.snapshot()}],worldDrops:drops.toJSON(),edits:world.exportEdits()};
 expect(dto.composters).toEqual(template.composters);expect(template.edits).toHaveLength(19);for(const[x,y,z,id]of template.edits)expect(world.getBlock(x,y,z)).toBe(id);
 dto.dimensions={version:1,active:'overworld',inactive:{nether:{...captureDimensionWorld(dto),generatorVersion:1}},links:[]};expect(()=>inspectWorldSaveImport(new TextEncoder().encode(JSON.stringify(dto)))).not.toThrow();const raw=serializeSave(dto);expect(()=>inspectWorldSaveImport(new TextEncoder().encode(raw))).not.toThrow();const cold=parseSave(raw);
 for(const key of['inventory','inventoryPending','agent','chests','worldDrops']as const)expect(cold[key]).toEqual(dto[key]);const other=replaceDimensionWorld(cold,cold.dimensions!.inactive.nether!);other.chests![0].state.slots[26]!.damage=1;expect(cold.chests![0].state.slots[26]).toEqual(piece(41));
 const corrupt=JSON.parse(raw);corrupt.inventory.equipment.chest.damage=240;expect(()=>inspectWorldSaveImport(new TextEncoder().encode(JSON.stringify(corrupt)))).toThrow();expect(Inventory.fromJSON(cold.inventory).toJSON()).toEqual(inv.toJSON());
});
it('refused death receiver and reentry preserve worn owners; retry transfers once and keepInventory retains gear',()=>{
 const inv=new Inventory();inv.swapEquipment('chest',piece(13));const pending=[piece(29)];const death:PlayerDeathState={phase:'pending',position:{x:0,y:80,z:0},keepInventory:false};const transfer=new PlayerDeathTransfer();let commits=0,clears=0;const before=inv.toJSON();
 expect(transfer.tryTransfer(inv,pending,death,()=>null,()=>{clears++;})).toBe(false);expect(inv.toJSON()).toEqual(before);expect(clears).toBe(0);
 const seen:ReadonlyArray<ItemStack>[]=[];expect(transfer.tryTransfer(inv,pending,death,stacks=>{seen.push(structuredClone(stacks));expect(transfer.tryTransfer(inv,pending,death,()=>null,()=>{})).toBe(false);return{commit(){commits++;return true;}};},()=>{clears++;})).toBe(true);
 expect(seen).toEqual([[piece(13),piece(29)]]);expect(commits).toBe(1);expect(clears).toBe(1);expect(inv.equipment.chest).toBeNull();expect(transfer.tryTransfer(inv,[],death,()=>{throw Error('duplicate');},()=>{clears++;})).toBe(true);expect(commits).toBe(1);expect(clears).toBe(1);
 inv.swapEquipment('chest',piece(7));const keep:PlayerDeathState={phase:'pending',position:{x:0,y:80,z:0},keepInventory:true};expect(transfer.tryTransfer(inv,[],keep,()=>{throw Error('kept');},()=>{})).toBe(true);expect(inv.equipment.chest).toEqual(piece(7));
});

it('strict Chest boundary rejects corrupt newarmor wear/count and unreadable metadata without getter effects',()=>{
 expect(readChestStack(piece(23))).toEqual(piece(23));for(const bad of[{...piece(),count:2},piece(240),{...piece(),damage:NaN},{...piece(),damage:-1}])expect(()=>readChestStack(bad)).toThrow();let gets=0;const bad=piece();Object.defineProperty(bad,'damage',{enumerable:true,get(){gets++;return 1;}});expect(()=>readChestStack(bad)).toThrow();expect(gets).toBe(0);
});

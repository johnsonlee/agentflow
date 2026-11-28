import {afterEach,expect,it,vi} from 'vitest';
import {AIR,World,Inventory,PlayerStatusOwner,createAgent,blockId,reserveInventoryMutation} from '@craft/engine';
import {Game} from '../src/application/game';
/** Actual Game method/getters on an explicit prototype seam; constructor/DOM/input are not exercised. */
function setup(){const g=Object.create(Game.prototype)as Game,world=new World(1),c=world.getChunk(0,0);c.blocks.fill(AIR);c.light.fill(0xf0);world.setBlock(2,40,2,blockId('stone'));Object.assign(g,{world,timeOfDay:.25,running:true,paused:true,prepared:false,stopped:false,dead:false,recoverySections:[],runner:null,inventory:new Inventory(),agent:createAgent(2,40,2),chests:new Map(),brewingStands:new Map(),leashes:{busy:false},balloons:{busy:false},mobs:{fireballBusy:false},statusOwner:new PlayerStatusOwner()});Reflect.set(Game,'activeWriter',g);Reflect.set(Game,'handoffBusy',false);return g;}
const bounds={min:{x:2,y:40,z:2},size:{x:1,y:1,z:1}};
afterEach(()=>{Reflect.set(Game,'activeWriter',null);Reflect.set(Game,'handoffBusy',false);vi.restoreAllMocks();});
it('prepares a paused active source without save or owners and invalidates on session/time/world change',()=>{
 const g=setup(),save=vi.spyOn(g,'save'),bag=g.inventory.toJSON(),edits=g.world.exportEdits(),prepared=g.prepareStaticModel(bounds);expect(prepared.current()).toBe(true);expect(save).not.toHaveBeenCalled();expect(g.inventory.toJSON()).toEqual(bag);expect(g.world.exportEdits()).toEqual(edits);g.timeOfDay+=.01;expect(prepared.current()).toBe(false);g.timeOfDay-=.01;Reflect.set(Game,'activeWriter',null);expect(prepared.current()).toBe(false);
});
it.each([['paused',false],['running',false],['prepared',true],['stopped',true],['dead',true],['runner',{}],['recoverySections',['saved items']]]as const)('refuses unavailable Game state %s', (key,value)=>{const g=setup();Reflect.set(g,key,value);expect(()=>g.prepareStaticModel(bounds)).toThrow();});
it('refuses actual inventory/source leases and a handoff without touching the pending owner',()=>{
 const g=setup(),before=g.inventory.toJSON(),lease=reserveInventoryMutation(g.inventory)!;expect(lease).not.toBeNull();expect(()=>g.prepareStaticModel(bounds)).toThrow();expect(g.inventory.toJSON()).toEqual(before);lease.cancel();const source=g.world.reserveBlockBatch([[2,40,2,blockId('dirt')]])!;expect(()=>g.prepareStaticModel(bounds)).toThrow();source.release();Reflect.set(Game,'handoffBusy',true);expect(()=>g.prepareStaticModel(bounds)).toThrow();
});

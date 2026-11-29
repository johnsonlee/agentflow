import {Tile,hex} from '../atlas/pixels';

/** Original 16px open-link silhouette, not extracted/recolored native artwork or worn geometry. */
export const CHAINMAIL_TILE_GENERATORS = Object.freeze({
  item_chainmail_chestplate: (tile:Tile):Tile => tile.fill((x,y)=>{
    const torso=y>=2&&y<=13&&(y<=6?x>=1&&x<=14&&!(x>=6&&x<=9&&y<=4):x>=4&&x<=11);
    if(!torso)return null;
    // Alternating open links leave transparent holes; highlights imply overlapping metal.
    if((x+y)%4===0)return null;
    return hex((x-y+16)%4===0?'#d4dde0':(x+y)%2===0?'#83949b':'#46575e');
  }),
});

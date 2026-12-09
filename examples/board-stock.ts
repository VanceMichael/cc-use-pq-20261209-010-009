import { packet, scarf, scarfProof } from './stock.js';

/*
 * pq-20261209-010-009 场景夹具：
 *
 * 某款 coat 的平铺参照在两个时点之间更新了袖边颜色。旧主图 coat-hero
 * （渲染图）仍保留旧袖边色，复算时只有 sleeve 区域超差；另一渠道只使用
 * 实拍 coat-live，其袖边像素落在新旧参照都容忍的桥接色上，复算仍然合格。
 * 另有未换参照的 scarf 照常核查。
 *
 * 颜色（合成像素，非真实照片）：
 *   OLD     #51340D (81,52,13)  旧袖边色，整块 sleeve
 *   NEW     #694219 (105,66,25) 新袖边色，仅变更条 K（6 像素）
 *   BRIDGE  #5D3B13 (93,59,19)  实拍的桥接色，与 OLD/NEW 的最大通道差都是 12
 * sleeve 策略 maxDelta=12、maxMisses=4：
 *   旧主图对新参照在 K 上产生 6 个超差像素（>4）→ mismatch；
 *   实拍对旧/新参照都只有 delta==12（不计超差）→ match。
 */

export const sleeveBox={x:18,y:2,width:4,height:12} as const;
export const changeStrip={x:18,y:2,width:2,height:3} as const;
export const oldSleeveColour='#51340D';
export const newSleeveColour='#694219';
export const bridgeSleeveColour='#5D3B13';

export const boardCatalogue={
  collection:'winter-fabric-board',
  variants:[
    {id:'coat',revision:'sample-b',title:'合成秋冬夹克',reference:'coat-proof',requireDetail:false,
      contributors:['desk','studio'],areas:[
        {id:'body',box:{x:1,y:2,width:15,height:12},maxDelta:8,maxMisses:0},
        {id:'sleeve',box:{...sleeveBox},maxDelta:12,maxMisses:4},
      ]},
    {id:'scarf',revision:'sample-a',title:'合成围巾',reference:'scarf-proof',requireDetail:false,
      contributors:['desk'],areas:[{id:'body',box:{x:0,y:0,width:9,height:5},maxDelta:2,maxMisses:0}]},
  ],
};

const coatCanvas={width:24,height:16,product:'coat',revision:'sample-b',background:'#424D62'};

/** 时点一：旧平铺参照，整块袖边为旧色。 */
export const boardProofOld={
  ...coatCanvas,id:'coat-proof',author:'desk',origin:'photograph' as const,
  purpose:'reference' as const,source:'',
  rectangles:[{box:{...sleeveBox},colour:oldSleeveColour}],
};

/** 旧主图（渠道 web 使用的渲染主图），与旧参照完全一致。 */
export const boardHeroOld={
  ...coatCanvas,id:'coat-hero',author:'studio',origin:'render' as const,
  purpose:'hero' as const,source:'coat-proof',
  rectangles:[{box:{...sleeveBox},colour:oldSleeveColour}],
};

/** 另一渠道使用的不受影响实拍：变更条为桥接色，其余袖边为旧色。 */
export const boardPhotoLive={
  ...coatCanvas,id:'coat-live',author:'desk',origin:'photograph' as const,
  purpose:'hero' as const,source:'coat-proof',
  rectangles:[
    {box:{...sleeveBox},colour:oldSleeveColour},
    {box:{...changeStrip},colour:bridgeSleeveColour},
  ],
};

/** 时点二：运营更新后的平铺参照，变更条改为新袖边色。 */
export const boardProofNew={
  ...coatCanvas,id:'coat-proof',author:'desk',origin:'photograph' as const,
  purpose:'reference' as const,source:'',
  rectangles:[
    {box:{...sleeveBox},colour:oldSleeveColour},
    {box:{...changeStrip},colour:newSleeveColour},
  ],
};

/** 合格备用主图（实拍）：像素与新参照一致，确认后可填补撤换位。 */
export const boardReplacement={
  ...coatCanvas,id:'coat-replace',author:'desk',origin:'photograph' as const,
  purpose:'hero' as const,source:'coat-proof',
  rectangles:[
    {box:{...sleeveBox},colour:oldSleeveColour},
    {box:{...changeStrip},colour:newSleeveColour},
  ],
};

export const boardNotices=[{image:'coat-hero',label:'演示效果图',origin:'render' as const}];

/** 渠道一：允许渲染，按 id 排序的第一个 hero 是旧主图 coat-hero。 */
export const webChannel={outlet:'web',permitsRender:true,needsDetail:false,heroLimit:1,products:['coat','scarf']};

/** 渠道二：不允许渲染，只能选到实拍 coat-live。 */
export const storeChannel={outlet:'store',permitsRender:false,needsDetail:false,heroLimit:1,products:['coat','scarf']};

/** 只核查未换参照商品的渠道。 */
export const scarfChannel={outlet:'scarf-only',permitsRender:false,needsDetail:false,heroLimit:1,products:['scarf']};

export interface BoardPackets {
  oldReference:Buffer;
  hero:Buffer;
  livePhoto:Buffer;
  newReference:Buffer;
  replacement:Buffer;
  scarfHero:Buffer;
  scarfProof:Buffer;
}

export function boardPackets():BoardPackets {
  return {
    oldReference:packet(boardProofOld),
    hero:packet(boardHeroOld),
    livePhoto:packet(boardPhotoLive),
    newReference:packet(boardProofNew),
    replacement:packet(boardReplacement),
    scarfHero:packet(scarf),
    scarfProof:packet(scarfProof),
  };
}

/** 时点一证据档的五个成员（旧参照 + 旧主图 + 不受影响实拍 + 围巾两件）。 */
export function oldEvidencePackets(p:BoardPackets=boardPackets()):Buffer[] {
  return [p.oldReference,p.hero,p.livePhoto,p.scarfHero,p.scarfProof];
}

/** 时点二证据档：参照已更新，旧主图与实拍字节不变。 */
export function newEvidencePackets(p:BoardPackets=boardPackets()):Buffer[] {
  return [p.newReference,p.hero,p.livePhoto,p.scarfHero,p.scarfProof];
}

/** 替换证据档：在时点二基础上加入合格备用图（旧主图仍保留作为撤回依据）。 */
export function replacementEvidencePackets(p:BoardPackets=boardPackets()):Buffer[] {
  return [p.newReference,p.hero,p.livePhoto,p.replacement,p.scarfHero,p.scarfProof];
}

/** 后到的书面说明：只引用时点一的旧参照摘要。 */
export function staleStatement(oldReferenceChecksum:string) {
  return {
    id:'note-old-reference',
    author:'operations',
    about:'coat-hero',
    text:'旧平铺参照 coat-proof 的袖边颜色才是门店标准，旧主图袖边无误，请维持原陈列。',
    pointsTo:{kind:'reference',id:'coat-proof',checksum:oldReferenceChecksum},
  };
}

/** 读不完整的书面说明（截断 JSON 的原始字节由测试/流程直接写入）。 */
export const brokenStatementText='{"id":"note-broken","text":"说明只写了一半';

/** 损坏的版次记录（截断 JSON）。 */
export const brokenRevisionText='{"product":"coat","revision":"sample-b","reference":"coat-proof"';

/** 结构合法但没有证据效力的版次记录。 */
export const revisionRecord={product:'coat',revision:'sample-b',reference:'coat-proof',note:'运营登记的版次说明'};

import { checkKey, checkNumber, EvidenceError } from '../media/bytes.js';
import type { Origin, Purpose } from '../media/image.js';
import type { AreaResult } from './comparison.js';
import { fingerprint, object } from './catalogue.js';
import type { Card, ProductDecision, Review } from './decision.js';
import { detectChange } from '../desk/proof.js';
import { arrangeShelf, readChannelRule, type ChannelRule } from './shelves.js';

/*
 * 陈列清单台账（display-list board）
 *
 * 一个 DisplayList 是门店在某个证据时点保存的渠道陈列清单：它把渠道规则、
 * 当时的证据摘要和每个实际陈列位（slot）所用图片的字节身份与比对结论一起
 * 密封。清单文件只增不改，作为两个时点中的历史快照仍可对照原始证据复核。
 *
 * 证据更新（例如运营更换某款的平铺参照）后，evaluateList 逐位复算：
 * 只有“当前材料自身不再合格”的陈列位才判 withdrawn，并附上可追溯的区域
 * 证据；同一清单里仍然合格的其他位与其他渠道的清单不受影响。
 *
 * 后到书面说明、损坏版次记录和备用图片都不能自动恢复陈列位；只有把备用
 * 图片送入证据档、独立审核通过，并由显式 replace 命令确认后，才会追加
 * 替换记录并签发新的清单版本。
 */

export type AreaOutcome = AreaResult['outcome'];
export type SlotVerdictState = 'kept' | 'withdrawn';
export type WithdrawalCause =
  | 'area-mismatch'
  | 'area-missing'
  | 'disclosure'
  | 'reference-missing'
  | 'image-absent'
  | 'product-absent'
  | 'policy'
  | 'role-changed'
  | 'none';

export interface AreaSnapshot {
  id:string;
  outcome:AreaOutcome;
  x:number; y:number; width:number; height:number;
  maxDelta:number;
  maxMisses:number;
  misses:number;
  peak:number|null;
  failing:boolean;
}

export interface ListSlot {
  role:Purpose;
  image:string;
  checksum:string;
  origin:Origin;
  disclosure:Card['disclosure'];
  referenceId:string|null;
  referenceChecksum:string|null;
  areas:AreaSnapshot[];
}

export interface ListProduct {
  id:string;
  revision:string;
  reference:{id:string;checksum:string}|null;
  listed:boolean;
  gaps:string[];
  slots:ListSlot[];
}

export interface DisplayList {
  kind:'display-list';
  version:1;
  generation:number;
  id:string;
  outlet:string;
  collection:string;
  rule:ChannelRule;
  source:string;
  selection:string;
  supersedes:string|null;
  products:ListProduct[];
  seal:string;
}

export interface ReferencePin {
  product:string;
  id:string|null;
  checksum:string|null;
}

export interface PriorSlotInfo {
  source:string;
  referenceChecksum:string|null;
  cardChecksum:string|null;
  areas:AreaSnapshot[];
}

export interface SlotVerdict {
  product:string;
  listId:string;
  outlet:string;
  role:Purpose;
  listedImage:{id:string;checksum:string};
  listSource:string;
  currentSource:string;
  reference:{
    id:string|null;
    listedChecksum:string|null;
    currentChecksum:string|null;
    changed:boolean;
  };
  current:{
    image:string;
    checksum:string;
    state:Card['state'];
    disclosure:Card['disclosure'];
    origin:Origin;
    purpose:Purpose;
  }|null;
  checksumChanged:boolean;
  verdict:SlotVerdictState;
  cause:WithdrawalCause;
  reasons:string[];
  areas:AreaSnapshot[];
  prior:PriorSlotInfo|null;
}

export interface ListEvaluation {
  kind:'list-evaluation';
  listId:string;
  outlet:string;
  listSource:string;
  currentSource:string;
  priorSource:string|null;
  products:Array<{id:string;revision:string;currentResult:string|null;listedAtIssue:boolean}>;
  verdicts:SlotVerdict[];
  withdrawals:SlotVerdict[];
  kept:SlotVerdict[];
}

export interface IntakeEntry {
  seq:number;
  kind:'statement'|'revision';
  digest:string;
  disposition:unknown;
  seal:string;
}

export interface ReplacementEntry {
  seq:number;
  kind:'confirmed-replacement';
  product:string;
  role:Purpose;
  withdrawn:{image:string;checksum:string;cause:WithdrawalCause};
  replacement:{image:string;checksum:string;origin:Origin};
  evidenceSource:string;
  reference:{id:string|null;checksum:string|null};
  areas:AreaSnapshot[];
  confirmation:'explicit-command';
  seal:string;
}

export interface BoardState {
  kind:'board-state';
  version:1;
  listId:string;
  listSeal:string;
  listSource:string;
  outlet:string;
  collection:string;
  rule:ChannelRule;
  currentSource:string;
  priorSource:string|null;
  verdicts:SlotVerdict[];
  intake:IntakeEntry[];
  replacements:ReplacementEntry[];
  seal:string;
}

export interface StatementTarget {
  kind:'reference'|'image'|'list';
  id:string;
  checksum:string|null;
}

export interface StatementDoc {
  id:string|null;
  author:string|null;
  about:string|null;
  text:string;
  pointsTo:StatementTarget|null;
}

export interface StatementDisposition {
  kind:'statement-disposition';
  readable:true;
  restores:false;
  effect:'none';
  disposition:string;
  reason:string;
  statement:StatementDoc;
  pinned:ReferencePin[];
  current:ReferencePin[];
}

export interface RevisionRecord {
  product:string;
  revision:string;
  reference:string|null;
  note:string|null;
}

export interface RevisionDisposition {
  kind:'revision-disposition';
  readable:true;
  restores:false;
  effect:'none';
  disposition:'recorded-no-evidentiary-effect';
  reason:string;
  record:RevisionRecord;
}

export interface EffectiveSlot {
  product:string;
  role:Purpose;
  image:string;
  checksum:string;
  status:'continued'|'replaced'|'withdrawn';
  basis:string;
  withdrawnImage:string|null;
  cause:WithdrawalCause|null;
  reasons:string[];
}

export interface BoardSummary {
  kind:'board-summary';
  listId:string;
  outlet:string;
  listSeal:string;
  currentSource:string;
  sealOk:true;
  totalSlots:number;
  continued:number;
  replaced:number;
  withdrawnOpen:number;
  allWithdrawalsResolved:boolean;
  effective:EffectiveSlot[];
  intake:IntakeEntry[];
  replacements:ReplacementEntry[];
}

function sealed<T extends object>(body:T):T & {seal:string} {
  const unsigned={...body} as Record<string,unknown>;
  delete unsigned.seal;
  return {...body,seal:fingerprint(unsigned)};
}

export function sealValid(doc:{seal:string}&object):boolean {
  const {seal,...body}=doc;
  return typeof seal==='string' && seal===fingerprint(body);
}

function areaSnapshots(report:Review,productId:string,card:Card):AreaSnapshot[] {
  const variant=report.catalogue.variants.find(row=>row.id===productId);
  return card.areas.map((area:AreaResult):AreaSnapshot=>{
    const spec=variant?.areas.find(row=>row.id===area.id);
    return {
      id:area.id,outcome:area.outcome,
      x:area.expected.x,y:area.expected.y,width:area.expected.width,height:area.expected.height,
      maxDelta:spec?.maxDelta??0,maxMisses:spec?.maxMisses??0,
      misses:area.misses,peak:area.peak,failing:area.outcome!=='match',
    };
  });
}

function slotFromCard(report:Review,product:ProductDecision,card:Card,role:Purpose):ListSlot {
  return {
    role,image:card.id,checksum:card.checksum,origin:card.origin,disclosure:card.disclosure,
    referenceId:product.reference?.id??null,referenceChecksum:product.reference?.checksum??null,
    areas:areaSnapshots(report,product.id,card),
  };
}

export interface BuildListOptions {
  id?:string;
  generation?:number;
  supersedes?:string|null;
  source?:string;
}

/**
 * Build the sealed display list that a store saves for a channel at the
 * current evidence point. Selection semantics mirror `arrangeShelf`; every
 * selected slot additionally pins its byte checksum and area verdicts.
 */
export function buildDisplayList(report:Review,ruleInput:unknown,options:BuildListOptions={}):DisplayList {
  const rule=readChannelRule(ruleInput);
  const shelf=arrangeShelf(report,rule);
  const listId=options.id===undefined?rule.outlet:checkKey(options.id,'list id');
  const products:ListProduct[]=shelf.decisions.map(decision=>{
    const product=report.products.find(row=>row.id===decision.id);
    if (!product) {
      throw new EvidenceError('missing',`channel decision references unknown product ${decision.id}`);
    }
    const slots=decision.assets.map(asset=>{
      const card=product.images.find(image=>image.id===asset.id);
      if (!card) {
        throw new EvidenceError('conflict',`selected asset ${asset.id} is missing from the review`);
      }
      return slotFromCard(report,product,card,asset.purpose);
    });
    return {
      id:decision.id,revision:decision.revision,
      reference:product.reference?{id:product.reference.id,checksum:product.reference.checksum}:null,
      listed:decision.listed,gaps:[...decision.gaps],slots,
    };
  });
  const body={
    kind:'display-list' as const,version:1 as const,
    generation:checkNumber(options.generation??1,'list generation',1,999),
    id:listId,outlet:rule.outlet,collection:report.collection,rule,
    source:options.source??report.source,selection:shelf.selection,
    supersedes:options.supersedes??null,products,
  };
  return sealed(body);
}

export function readDisplayList(value:unknown):DisplayList {
  const row=object(value,'display list');
  if (row.kind!=='display-list' || row.version!==1) {
    throw new EvidenceError('input','document is not a supported display list');
  }
  if (typeof row.seal!=='string') {
    throw new EvidenceError('input','display list lacks a seal');
  }
  const doc=value as DisplayList;
  if (!sealValid(doc)) {
    throw new EvidenceError('conflict','display list seal differs from its contents');
  }
  return doc;
}

export function listReferencePins(list:DisplayList):ReferencePin[] {
  return list.products.map(product=>({
    product:product.id,id:product.reference?.id??null,checksum:product.reference?.checksum??null,
  }));
}

function priorInfo(before:Review,productId:string,slot:ListSlot):PriorSlotInfo {
  const product=before.products.find(row=>row.id===productId);
  const card=product?.images.find(image=>image.id===slot.image);
  return {
    source:before.source,
    referenceChecksum:product?.reference?.checksum??null,
    cardChecksum:card?.checksum??null,
    areas:card?areaSnapshots(before,productId,card):[],
  };
}

function evaluateSlot(report:Review,list:DisplayList,productRow:ListProduct,slot:ListSlot,before:Review|null):SlotVerdict {
  const currentProduct=report.products.find(row=>row.id===productRow.id)??null;
  const reference={
    id:slot.referenceId ?? currentProduct?.reference?.id ?? null,
    listedChecksum:slot.referenceChecksum,
    currentChecksum:currentProduct?.reference?.checksum??null,
    changed:slot.referenceChecksum!==null && currentProduct?.reference?.checksum!==undefined &&
      currentProduct.reference!==null && slot.referenceChecksum!==currentProduct.reference.checksum,
  };
  const base={
    product:productRow.id,listId:list.id,outlet:list.outlet,role:slot.role,
    listedImage:{id:slot.image,checksum:slot.checksum},
    listSource:list.source,currentSource:report.source,reference,
  };
  if (!currentProduct) {
    return {
      ...base,current:null,checksumChanged:false,verdict:'withdrawn',cause:'product-absent',
      reasons:[`product ${productRow.id} is absent from the current evidence`],areas:[],
      prior:before?priorInfo(before,productRow.id,slot):null,
    };
  }
  const card=currentProduct.images.find(image=>image.id===slot.image)??null;
  if (!card) {
    return {
      ...base,current:null,checksumChanged:false,verdict:'withdrawn',cause:'image-absent',
      reasons:[`slot image ${slot.image} is not admitted in the current evidence`],areas:[],
      prior:before?priorInfo(before,productRow.id,slot):null,
    };
  }
  const areas=areaSnapshots(report,productRow.id,card);
  const reasons:string[]=[];
  if (card.purpose!==slot.role) {
    reasons.push(`slot role changed from ${slot.role} to ${card.purpose}`);
  }
  if (!list.rule.permitsRender && card.origin==='render') {
    reasons.push(`channel ${list.outlet} does not admit renderings`);
  }
  for (const area of areas) {
    if (area.failing) {
      reasons.push(`${area.id}: ${area.outcome} (misses ${area.misses}/${area.maxMisses}, peak ${area.peak??'-'}, maxDelta ${area.maxDelta})`);
    }
  }
  if (card.disclosure==='missing' || card.disclosure==='inconsistent') {
    reasons.push(`media notice ${card.disclosure}`);
  }
  let cause:WithdrawalCause='none';
  if (card.purpose!==slot.role) {
    cause='role-changed';
  } else if (!list.rule.permitsRender && card.origin==='render') {
    cause='policy';
  } else if (areas.some(area=>area.outcome==='mismatch')) {
    cause='area-mismatch';
  } else if (areas.some(area=>area.outcome==='missing')) {
    cause='area-missing';
  } else if (card.disclosure==='missing' || card.disclosure==='inconsistent') {
    cause='disclosure';
  } else if (!currentProduct.reference && areas.length===0) {
    cause='reference-missing';
  }
  return {
    ...base,
    current:{image:card.id,checksum:card.checksum,state:card.state,disclosure:card.disclosure,
      origin:card.origin,purpose:card.purpose},
    checksumChanged:card.checksum!==slot.checksum,
    verdict:reasons.length?'withdrawn':'kept',
    cause:reasons.length?cause:'none',
    reasons,areas,
    prior:before?priorInfo(before,productRow.id,slot):null,
  };
}

/**
 * Re-check every pinned slot of a saved list against the current review.
 * The result is slot-granular: a failing image withdraws only its own slot;
 * sibling slots and other channels are decided independently.
 */
export function evaluateList(report:Review,list:DisplayList,before:Review|null=null):ListEvaluation {
  const verdicts:SlotVerdict[]=[];
  for (const productRow of list.products) {
    for (const slot of productRow.slots) {
      verdicts.push(evaluateSlot(report,list,productRow,slot,before));
    }
  }
  return {
    kind:'list-evaluation',listId:list.id,outlet:list.outlet,
    listSource:list.source,currentSource:report.source,priorSource:before?.source??null,
    products:list.products.map(row=>({
      id:row.id,revision:row.revision,
      currentResult:report.products.find(p=>p.id===row.id)?.result??null,
      listedAtIssue:row.listed,
    })),
    verdicts,
    withdrawals:verdicts.filter(v=>v.verdict==='withdrawn'),
    kept:verdicts.filter(v=>v.verdict==='kept'),
  };
}

export function createBoardState(list:DisplayList,evaluation:ListEvaluation,previous:BoardState|null=null):BoardState {
  if (previous && (previous.listSeal!==list.seal || previous.listId!==list.id)) {
    throw new EvidenceError('conflict','board state belongs to a different display list');
  }
  const body={
    kind:'board-state' as const,version:1 as const,
    listId:list.id,listSeal:list.seal,listSource:list.source,
    outlet:list.outlet,collection:list.collection,rule:list.rule,
    currentSource:evaluation.currentSource,priorSource:evaluation.priorSource,
    verdicts:evaluation.verdicts,
    intake:previous?.intake??[],replacements:previous?.replacements??[],
  };
  return sealed(body);
}

export function loadBoardState(value:unknown):BoardState {
  const row=object(value,'board state');
  if (row.kind!=='board-state' || row.version!==1 || typeof row.seal!=='string') {
    throw new EvidenceError('input','document is not a supported board state');
  }
  const state=value as BoardState;
  if (!sealValid(state)) {
    throw new EvidenceError('conflict','board state seal differs from its contents');
  }
  return state;
}

function statePins(state:BoardState):{pinned:ReferencePin[];current:ReferencePin[]} {
  const pinned=new Map<string,ReferencePin>();
  const current=new Map<string,ReferencePin>();
  for (const verdict of state.verdicts) {
    const key=`${verdict.product}`;
    if (verdict.reference.listedChecksum) {
      pinned.set(key,{product:verdict.product,id:verdict.reference.id,checksum:verdict.reference.listedChecksum});
    }
    if (verdict.reference.currentChecksum) {
      current.set(key,{product:verdict.product,id:verdict.reference.id,checksum:verdict.reference.currentChecksum});
    }
  }
  return {pinned:[...pinned.values()],current:[...current.values()]};
}

function noteText(value:unknown):string {
  if (typeof value!=='string') {
    throw new EvidenceError('input','written statement needs a text field');
  }
  const cleaned=value.replace(/[\n\r\t]/g,'');
  if (!value || Buffer.byteLength(value,'utf8')>4000 || /[\p{Cc}\p{Cs}]/u.test(cleaned)) {
    throw new EvidenceError('input','written statement text is empty, too long, or contains invalid control characters');
  }
  return value;
}

function optionalLabel(value:unknown,label:string,maximum:number):string|null {
  if (value===undefined || value===null) {
    return null;
  }
  if (typeof value!=='string' || !value || value.trim()!==value ||
      Buffer.byteLength(value,'utf8')>maximum || /[\p{Cc}\p{Cs}]/u.test(value)) {
    throw new EvidenceError('input',`${label} contains invalid text`);
  }
  return value;
}

function targetOf(value:unknown):StatementTarget|null {
  if (value===undefined || value===null || value==='') {
    return null;
  }
  if (typeof value==='string') {
    return {kind:'reference',id:checkKey(value,'statement target'),checksum:null};
  }
  const row=object(value,'statement target');
  const kind=row.kind===undefined?'reference':row.kind;
  if (kind!=='reference' && kind!=='image' && kind!=='list') {
    throw new EvidenceError('input','statement target kind must be reference, image, or list');
  }
  let checksum:string|null=null;
  if (row.checksum!==undefined && row.checksum!==null) {
    if (typeof row.checksum!=='string' || !/^[0-9a-f]{64}$/.test(row.checksum)) {
      throw new EvidenceError('input','statement target checksum must be a sha256 hex digest');
    }
    checksum=row.checksum;
  }
  return {kind,id:checkKey(row.id,'statement target id'),checksum};
}

/** Parse a late written explanation. Truncated or unreadable JSON never reaches here. */
export function readStatement(value:unknown):StatementDoc {
  const row=object(value,'written statement');
  const pointsTo=targetOf(row.pointsTo ?? row.target ?? row.reference ?? null);
  return {
    id:optionalLabel(row.id,'statement id',60),
    author:optionalLabel(row.author,'statement author',100),
    about:optionalLabel(row.about,'statement about',60),
    text:noteText(row.text ?? row.body ?? row.statement),
    pointsTo,
  };
}

/**
 * Classify what a statement points at. A statement is never evidence and can
 * never restore a slot: the disposition only records whether it targets the
 * superseded reference pinned by the historical list, the current reference,
 * or something unrecognised.
 */
export function classifyStatement(statement:StatementDoc,pinned:ReferencePin[],current:ReferencePin[]=[]):StatementDisposition {
  const base={kind:'statement-disposition' as const,readable:true as const,restores:false as const,
    effect:'none' as const,statement,pinned,current};
  const target=statement.pointsTo;
  if (!target) {
    return {...base,disposition:'recorded-without-target',
      reason:'statement does not identify a reference, image, or list; it has no evidentiary effect'};
  }
  if (target.checksum) {
    if (current.some(pin=>pin.checksum===target.checksum)) {
      return {...base,disposition:'points-to-current-reference',
        reason:'statement cites the current reference digest; a written claim still cannot override pixel findings or restore a slot'};
    }
    const old=pinned.find(pin=>pin.checksum===target.checksum);
    if (old) {
      return {...base,disposition:'stale-pinned-reference',
        reason:`statement only points at the earlier reference ${old.id} pinned by the saved list (${target.checksum.slice(0,12)}…), which the current re-check has superseded`};
    }
    return {...base,disposition:'unrecognized-checksum',
      reason:'statement cites a digest that matches neither the pinned nor the current reference'};
  }
  if (target.kind==='reference') {
    const pin=pinned.find(row=>row.id===target.id);
    const currentPin=current.find(row=>row.id===target.id);
    if (pin && currentPin && pin.checksum && currentPin.checksum && pin.checksum!==currentPin.checksum) {
      return {...base,disposition:'stale-reference-identity',
        reason:`statement names reference ${target.id} without a digest; that reference identity now carries different bytes (${String(pin.checksum).slice(0,12)}… → ${String(currentPin.checksum).slice(0,12)}…), so the claim can only refer to the old edition`};
    }
    if (pin) {
      return {...base,disposition:'reference-claim-without-checksum',
        reason:`statement names reference ${target.id} but supplies no byte digest; its edition cannot be established and it cannot restore the slot`};
    }
  }
  return {...base,disposition:'unrelated-target',
    reason:`statement points at ${target.kind} ${target.id} outside the saved list; no slot is restored`};
}

export function classifyStatementForState(statement:StatementDoc,state:BoardState):StatementDisposition {
  const pins=statePins(state);
  return classifyStatement(statement,pins.pinned,pins.current);
}

/** Parse a damaged-or-valid revision (版次) record. */
export function readRevisionRecord(value:unknown):RevisionRecord {
  const row=object(value,'revision record');
  const product=checkKey(row.product,'revision record product');
  const revision=checkKey(row.revision,'revision record revision');
  let reference:string|null=null;
  if (row.reference!==undefined && row.reference!==null && row.reference!=='') {
    reference=checkKey(row.reference,'revision record reference');
  }
  const note=optionalLabel(row.note,'revision record note',400);
  return {product,revision,reference,note};
}

export function classifyRevision(record:RevisionRecord,knownProducts:string[]):RevisionDisposition {
  if (!knownProducts.includes(record.product)) {
    throw new EvidenceError('missing',`revision record names product ${record.product} absent from the display list`);
  }
  return {
    kind:'revision-disposition',readable:true,restores:false,effect:'none',
    disposition:'recorded-no-evidentiary-effect',
    reason:'a revision record is a claim about editions; it does not replace admitted evidence and cannot restore a withdrawn slot',
    record,
  };
}

export function registerIntake(state:BoardState,entry:{kind:IntakeEntry['kind'];digest:string;disposition:unknown}):BoardState {
  const seq=state.intake.length+1;
  const record:IntakeEntry={seq,...entry,seal:fingerprint({seq,kind:entry.kind,digest:entry.digest,disposition:entry.disposition})};
  return sealed({...state,intake:[...state.intake,record]});
}

function findCard(report:Review,imageId:string):{product:ProductDecision;card:Card} {
  const key=checkKey(imageId,'replacement image');
  for (const product of report.products) {
    const card=product.images.find(image=>image.id===key);
    if (card) {
      return {product,card};
    }
  }
  throw new EvidenceError('missing',`replacement image ${key} is not admitted in the current evidence archive`);
}

function replacementForVerdict(state:BoardState,verdict:SlotVerdict):ReplacementEntry|undefined {
  return state.replacements
    .filter(entry=>entry.product===verdict.product && entry.role===verdict.role &&
      entry.withdrawn.image===verdict.listedImage.id)
    .sort((a,b)=>a.seq-b.seq).at(-1);
}

/**
 * The only governed way to restore a withdrawn position: the backup image
 * must already be admitted in an evidence archive, independently pass every
 * comparison and disclosure rule for its slot role and channel policy, and
 * the operator must invoke this explicit confirmation. Appends a sealed
 * replacement entry to the state and issues a new list version that keeps
 * every still-valid slot and swaps in the confirmed replacement.
 */
export function confirmReplacement(report:Review,list:DisplayList,state:BoardState,imageId:string):{
  state:BoardState;entry:ReplacementEntry;nextList:DisplayList;
} {
  if (state.listSeal!==list.seal || state.listId!==list.id) {
    throw new EvidenceError('conflict','board state does not match the saved display list');
  }
  const {product,card}=findCard(report,imageId);
  if (card.state!=='valid') {
    throw new EvidenceError('conflict',
      `replacement ${card.id} has unresolved review findings: ${card.reasons.join('; ')||'review not cleared'}`);
  }
  if (!state.rule.permitsRender && card.origin==='render') {
    throw new EvidenceError('conflict',`channel ${state.outlet} does not admit renderings`);
  }
  if (state.replacements.some(entry=>entry.replacement.image===card.id)) {
    throw new EvidenceError('conflict',`image ${card.id} has already been confirmed as a replacement`);
  }
  const open=state.verdicts.filter(verdict=>
    verdict.verdict==='withdrawn' && verdict.product===product.id && verdict.role===card.purpose &&
    !replacementForVerdict(state,verdict));
  if (!open.length) {
    throw new EvidenceError('conflict',
      `no open ${card.purpose} withdrawal for product ${product.id} matches replacement ${card.id}`);
  }
  if (open.length>1) {
    throw new EvidenceError('conflict',
      `replacement ${card.id} matches ${open.length} open ${card.purpose} slots; confirm one list at a time`);
  }
  const target=open[0]!;
  if (card.id===target.listedImage.id) {
    throw new EvidenceError('conflict','a replacement must be a different admitted image identity');
  }
  const areas=areaSnapshots(report,product.id,card);
  if (areas.some(area=>area.failing)) {
    throw new EvidenceError('conflict','replacement still has failing comparison areas');
  }
  const seq=state.replacements.length+1;
  const entryBody={
    seq,kind:'confirmed-replacement' as const,product:product.id,role:card.purpose,
    withdrawn:{image:target.listedImage.id,checksum:target.listedImage.checksum,cause:target.cause},
    replacement:{image:card.id,checksum:card.checksum,origin:card.origin},
    evidenceSource:report.source,
    reference:{id:product.reference?.id??null,checksum:product.reference?.checksum??null},
    areas,confirmation:'explicit-command' as const,
  };
  const entry:ReplacementEntry={...entryBody,seal:fingerprint(entryBody)};
  const updated=sealed({...state,replacements:[...state.replacements,entry]});
  const nextList=reissueDisplayList(list,report,updated);
  return {state:updated,entry,nextList};
}

/**
 * Issue the next list version from the historical list plus the current
 * evidence and confirmed replacements. Open withdrawals stay excluded until
 * a replacement is confirmed; the original list file is never rewritten.
 */
export function reissueDisplayList(list:DisplayList,report:Review,state:BoardState):DisplayList {
  const products:ListProduct[]=list.products.map(productRow=>{
    const currentProduct=report.products.find(row=>row.id===productRow.id)??null;
    const slots:ListSlot[]=[];
    const gaps=[...productRow.gaps];
    for (const slot of productRow.slots) {
      const replacement=state.replacements.find(entry=>
        entry.product===productRow.id && entry.role===slot.role && entry.withdrawn.image===slot.image);
      if (replacement) {
        const found=findCard(report,replacement.replacement.image);
        slots.push(slotFromCard(report,found.product,found.card,slot.role));
        continue;
      }
      const verdict=state.verdicts.find(v=>
        v.product===productRow.id && v.role===slot.role && v.listedImage.id===slot.image);
      if (verdict?.verdict==='withdrawn') {
        gaps.push(`slot ${slot.image} withdrawn (${verdict.cause}) pending a qualified replacement`);
        continue;
      }
      const card=currentProduct?.images.find(image=>image.id===slot.image)??null;
      if (!currentProduct || !card) {
        gaps.push(`slot ${slot.image} is no longer present in the current evidence`);
        continue;
      }
      slots.push(slotFromCard(report,currentProduct,card,slot.role));
    }
    return {
      id:productRow.id,revision:currentProduct?.revision??productRow.revision,
      reference:currentProduct?.reference?{id:currentProduct.reference.id,checksum:currentProduct.reference.checksum}
        :productRow.reference,
      listed:slots.length>0,gaps,slots,
    };
  });
  const body={
    kind:'display-list' as const,version:1 as const,generation:list.generation+1,
    id:list.id,outlet:list.outlet,collection:list.collection,rule:list.rule,
    source:report.source,selection:list.selection,supersedes:list.seal,products,
  };
  return sealed(body);
}

export function boardSummary(state:BoardState):BoardSummary {
  const effective:EffectiveSlot[]=state.verdicts.map(verdict=>{
    const replacement=replacementForVerdict(state,verdict);
    if (verdict.verdict==='kept') {
      return {
        product:verdict.product,role:verdict.role,image:verdict.listedImage.id,
        checksum:verdict.listedImage.checksum,status:'continued',
        basis:'the pinned material still passes the current reference, areas, and disclosure rules',
        withdrawnImage:null,cause:null,reasons:[],
      };
    }
    if (replacement) {
      return {
        product:verdict.product,role:verdict.role,image:replacement.replacement.image,
        checksum:replacement.replacement.checksum,status:'replaced',
        basis:`confirmed replacement entry #${replacement.seq} against evidence ${replacement.evidenceSource.slice(0,12)}…`,
        withdrawnImage:verdict.listedImage.id,cause:verdict.cause,reasons:verdict.reasons,
      };
    }
    return {
      product:verdict.product,role:verdict.role,image:verdict.listedImage.id,
      checksum:verdict.listedImage.checksum,status:'withdrawn',
      basis:verdict.cause,reasons:[...verdict.reasons],withdrawnImage:null,cause:verdict.cause,
    };
  });
  const withdrawnOpen=effective.filter(slot=>slot.status==='withdrawn').length;
  const withdrawnTotal=state.verdicts.filter(v=>v.verdict==='withdrawn').length;
  return {
    kind:'board-summary',listId:state.listId,outlet:state.outlet,listSeal:state.listSeal,
    currentSource:state.currentSource,sealOk:true,totalSlots:state.verdicts.length,
    continued:effective.filter(slot=>slot.status==='continued').length,
    replaced:effective.filter(slot=>slot.status==='replaced').length,
    withdrawnOpen,
    allWithdrawalsResolved:withdrawnTotal===0 || withdrawnOpen===0,
    effective,intake:state.intake,replacements:state.replacements,
  };
}

/**
 * Verify a saved list against an evidence review. Original lists replay
 * exactly through the shelf builder; governed reissues fall back to
 * seal-plus-slot replay against the current evidence.
 */
export function verifyDisplayList(report:Review,value:unknown):{
  ok:boolean;source:string;difference:string|null;mode:'reconstructed'|'seal-slots';
} {
  const row=object(value,'display list');
  if (row.kind!=='display-list' || row.version!==1 || typeof row.seal!=='string') {
    return {ok:false,source:report.source,difference:'list.document',mode:'reconstructed'};
  }
  const doc=value as DisplayList;
  if (!sealValid(doc)) {
    return {ok:false,source:report.source,difference:'list.seal',mode:'reconstructed'};
  }
  try {
    const reconstructed=buildDisplayList(report,doc.rule,{
      id:doc.id,generation:doc.generation,supersedes:doc.supersedes,
    });
    const difference=detectChange(reconstructed,doc,'list');
    if (!difference) {
      return {ok:true,source:report.source,difference:null,mode:'reconstructed'};
    }
  } catch (err) {
    if (!(err instanceof EvidenceError)) {
      throw err;
    }
  }
  const evaluation=evaluateList(report,doc);
  const bad=evaluation.verdicts.find(verdict=>verdict.verdict==='withdrawn' || verdict.checksumChanged);
  if (bad) {
    return {
      ok:false,source:report.source,mode:'seal-slots',
      difference:`list.products slot ${bad.product}/${bad.role}/${bad.listedImage.id} does not match the current evidence (${bad.cause})`,
    };
  }
  return {ok:true,source:report.source,difference:null,mode:'seal-slots'};
}

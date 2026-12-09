import { reviewCatalogue } from '../src/review/decision.js';
import { decodeImage } from '../src/media/image.js';
import {
  boardSummary, buildDisplayList, classifyStatement, confirmReplacement,
  createBoardState, evaluateList, loadBoardState, readStatement, registerIntake,
} from '../src/review/board.js';
import {
  boardCatalogue, boardNotices, boardPackets, oldEvidencePackets,
  newEvidencePackets, replacementEvidencePackets, staleStatement,
  webChannel, storeChannel,
} from './board-stock.js';

/*
 * 完整办理流程（不写文件，全部在进程内复算）：
 * 1. 时点一证据档下，web 与 store 两个渠道各自保存密封展示清单；
 * 2. 运营更换 coat 平铺参照后，对两份旧清单逐位复算并生成撤回台账；
 * 3. 只指向旧参照的书面说明被登记为 stale-pinned-reference，不恢复任何位；
 * 4. 合格备用图进入时点三证据档并通过审核，显式确认后签发新版清单。
 */

const packets=boardPackets();
const oldReview=reviewCatalogue(boardCatalogue,boardNotices,oldEvidencePackets(packets));
const newReview=reviewCatalogue(boardCatalogue,boardNotices,newEvidencePackets(packets));
const replaceReview=reviewCatalogue(boardCatalogue,boardNotices,replacementEvidencePackets(packets));

const webList=buildDisplayList(oldReview,webChannel,{id:'web'});
const storeList=buildDisplayList(oldReview,storeChannel,{id:'store'});

const webCheck=evaluateList(newReview,webList,oldReview);
const storeCheck=evaluateList(newReview,storeList,oldReview);
const webState=createBoardState(webList,webCheck);
const storeState=createBoardState(storeList,storeCheck);
void storeState;

const oldReferenceChecksum=decodeImage(packets.oldReference).fingerprint;
const note=readStatement(staleStatement(oldReferenceChecksum));
const disposition=classifyStatement(note,webList.products.map(product=>({
  product:product.id,id:product.reference?.id??null,checksum:product.reference?.checksum??null,
})));
const notedState=registerIntake(webState,{kind:'statement',digest:'demo-note-digest',disposition});

const confirmed=confirmReplacement(replaceReview,webList,loadBoardState(JSON.parse(JSON.stringify(notedState))),'coat-replace');
const finalSummary=boardSummary(confirmed.state);

const narrative={
  timePointOne:{
    ready:oldReview.ready,
    lists:{
      web:webList.products.flatMap(product=>product.slots.map(slot=>({product:product.id,role:slot.role,image:slot.image}))),
      store:storeList.products.flatMap(product=>product.slots.map(slot=>({product:product.id,role:slot.role,image:slot.image}))),
    },
  },
  afterReferenceUpdate:{
    webWithdrawals:webCheck.withdrawals.map(v=>({product:v.product,image:v.listedImage.id,cause:v.cause,reasons:v.reasons,
      referenceChanged:v.reference.changed,
      sleeve:v.areas.find(a=>a.id==='sleeve')??null})),
    storeWithdrawals:storeCheck.withdrawals.map(v=>({product:v.product,image:v.listedImage.id,cause:v.cause})),
    storeKept:storeCheck.kept.map(v=>({product:v.product,image:v.listedImage.id,sleeve:v.areas.find(a=>a.id==='sleeve')??null})),
    scarfStillReady:newReview.ready.includes('scarf'),
  },
  lateStatement:{disposition:disposition.disposition,restores:disposition.restores},
  afterConfirmedReplacement:{
    stateSeal:confirmed.state.seal,
    replacement:confirmed.entry,
    nextListGeneration:confirmed.nextList.generation,
    nextListSupersedesOldSeal:confirmed.nextList.supersedes===webList.seal,
    effective:finalSummary.effective,
    openWithdrawals:finalSummary.withdrawnOpen,
  },
  historyPreserved:{
    webListSeal:webList.seal,
    webListReplaysAgainstOldEvidence:buildDisplayList(oldReview,webChannel,{id:'web'}).seal===webList.seal,
  },
};

console.log(JSON.stringify(narrative,null,2));

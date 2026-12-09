import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeImage } from '../src/media/image.js';
import { reviewCatalogue } from '../src/review/decision.js';
import {
  boardSummary, buildDisplayList, classifyRevision, classifyStatement,
  classifyStatementForState, confirmReplacement, createBoardState, evaluateList,
  loadBoardState, readDisplayList, readRevisionRecord, readStatement,
  registerIntake, verifyDisplayList,
} from '../src/review/board.js';
import {
  boardCatalogue, boardNotices, boardPackets, brokenRevisionText, brokenStatementText,
  newEvidencePackets, oldEvidencePackets, replacementEvidencePackets,
  revisionRecord, staleStatement, storeChannel, webChannel,
} from '../examples/board-stock.js';

const packets=boardPackets();
const oldReview=reviewCatalogue(boardCatalogue,boardNotices,oldEvidencePackets(packets));
const newReview=reviewCatalogue(boardCatalogue,boardNotices,newEvidencePackets(packets));
const replaceReview=reviewCatalogue(boardCatalogue,boardNotices,replacementEvidencePackets(packets));

function coat(report:typeof oldReview) {
  return report.products.find(product=>product.id==='coat')!;
}

test('two channels save the two time-point-one display contents with different coat slots',()=>{
  assert.deepEqual(oldReview.ready,['coat','scarf']);
  const web=buildDisplayList(oldReview,webChannel,{id:'web'});
  const store=buildDisplayList(oldReview,storeChannel,{id:'store'});
  assert.equal(web.kind,'display-list');
  assert.equal(web.generation,1);
  assert.equal(web.supersedes,null);
  assert.deepEqual(web.products.map(p=>[p.id,p.slots.map(s=>s.image)]),[
    ['coat',['coat-hero']],['scarf',['scarf-hero']],
  ]);
  assert.deepEqual(store.products.map(p=>[p.id,p.slots.map(s=>s.image)]),[
    ['coat',['coat-live']],['scarf',['scarf-hero']],
  ]);
  // Every pinned slot carries its byte identity and area verdict snapshot.
  const heroSlot=web.products[0]!.slots[0]!;
  assert.equal(heroSlot.image,'coat-hero');
  assert.equal(heroSlot.checksum,decodeImage(packets.hero).fingerprint);
  assert.equal(heroSlot.referenceChecksum,coat(oldReview).reference!.checksum);
  assert.equal(heroSlot.areas.find(a=>a.id==='sleeve')?.outcome,'match');
  // The saved lists replay exactly against the time-point-one evidence.
  assert.deepEqual(verifyDisplayList(oldReview,web),{ok:true,source:oldReview.source,difference:null,mode:'reconstructed'});
  assert.equal(verifyDisplayList(oldReview,store).ok,true);
  assert.throws(()=>readDisplayList({...web,seal:'0'.repeat(64)}),/seal differs/);
});

test('after the reference update only the channel using the stale hero is withdrawn, with pixel evidence',()=>{
  const web=buildDisplayList(oldReview,webChannel,{id:'web'});
  const store=buildDisplayList(oldReview,storeChannel,{id:'store'});
  const webCheck=evaluateList(newReview,web,oldReview);
  const storeCheck=evaluateList(newReview,store,oldReview);

  // The old list no longer replays against the new evidence; the store list still does.
  assert.equal(verifyDisplayList(newReview,web).ok,false);
  assert.equal(verifyDisplayList(newReview,store).ok,true);
  assert.equal(verifyDisplayList(newReview,store).mode,'seal-slots');

  assert.deepEqual(webCheck.withdrawals.map(v=>[v.product,v.role,v.listedImage.id,v.cause]),[
    ['coat','hero','coat-hero','area-mismatch'],
  ]);
  assert.deepEqual(webCheck.kept.map(v=>v.listedImage.id),['scarf-hero']);

  const withdrawn=webCheck.withdrawals[0]!;
  assert.equal(withdrawn.reference.changed,true);
  assert.notEqual(withdrawn.reference.listedChecksum,withdrawn.reference.currentChecksum);
  assert.equal(withdrawn.reference.listedChecksum,coat(oldReview).reference!.checksum);
  assert.equal(withdrawn.reference.currentChecksum,coat(newReview).reference!.checksum);
  assert.equal(withdrawn.prior?.source,oldReview.source);
  const sleeve=withdrawn.areas.find(a=>a.id==='sleeve')!;
  assert.equal(sleeve.outcome,'mismatch');
  assert.equal(sleeve.misses,6);
  assert.equal(sleeve.maxMisses,4);
  assert.equal(sleeve.peak,24);
  assert.equal(sleeve.maxDelta,12);
  assert.equal(sleeve.failing,true);
  const body=withdrawn.areas.find(a=>a.id==='body')!;
  assert.equal(body.outcome,'match');
  assert.equal(body.misses,0);
  assert.match(withdrawn.reasons[0]!,/sleeve: mismatch \(misses 6\/4, peak 24, maxDelta 12\)/);

  // The other channel's real photo stays compliant against the new reference.
  assert.deepEqual(storeCheck.withdrawals,[]);
  const live=storeCheck.kept.find(v=>v.listedImage.id==='coat-live')!;
  assert.equal(live.verdict,'kept');
  assert.equal(live.cause,'none');
  const liveSleeve=live.areas.find(a=>a.id==='sleeve')!;
  assert.equal(liveSleeve.outcome,'match');
  assert.equal(liveSleeve.misses,0);
  assert.equal(liveSleeve.peak,12);
  // The unchanged product/channel is checked as usual in both lists.
  assert.ok(webCheck.kept.some(v=>v.product==='scarf'&&v.listedImage.id==='scarf-hero'));
  assert.ok(storeCheck.kept.some(v=>v.product==='scarf'&&v.listedImage.id==='scarf-hero'));
  assert.deepEqual(newReview.ready,['scarf']);
});

test('the board state is a sealed current record that carries no automatic restore',()=>{
  const web=buildDisplayList(oldReview,webChannel,{id:'web'});
  const check=evaluateList(newReview,web);
  const state=createBoardState(web,check);
  const loaded=loadBoardState(JSON.parse(JSON.stringify(state)));
  assert.equal(loaded.seal,state.seal);
  assert.equal(boardSummary(loaded).withdrawnOpen,1);
  assert.equal(boardSummary(loaded).allWithdrawalsResolved,false);
  assert.throws(()=>loadBoardState({...state,currentSource:'tampered'}),/seal differs/);
  assert.throws(()=>createBoardState(buildDisplayList(oldReview,storeChannel,{id:'store'}),check,state),
    /different display list/);
});

test('a late statement pointing only at the old reference is recorded but never restores',()=>{
  const web=buildDisplayList(oldReview,webChannel,{id:'web'});
  const state=createBoardState(web,evaluateList(newReview,web));
  const oldChecksum=coat(oldReview).reference!.checksum;
  const note=readStatement(staleStatement(oldChecksum));
  const disposition=classifyStatement(note,web.products.map(p=>({
    product:p.id,id:p.reference?.id??null,checksum:p.reference?.checksum??null,
  })));
  assert.equal(disposition.disposition,'stale-pinned-reference');
  assert.equal(disposition.restores,false);
  assert.equal(disposition.effect,'none');

  const viaState=classifyStatementForState(note,state);
  assert.equal(viaState.disposition,'stale-pinned-reference');

  const registered=registerIntake(state,{kind:'statement',digest:'a'.repeat(64),disposition:viaState});
  const reloaded=loadBoardState(JSON.parse(JSON.stringify(registered)));
  assert.equal(reloaded.intake.length,1);
  assert.equal(reloaded.intake[0]!.kind,'statement');
  assert.equal(boardSummary(reloaded).withdrawnOpen,1);
  // A note claiming the current reference has the same no-effect outcome.
  const currentNote=readStatement({text:'新参照也是这个颜色',pointsTo:{kind:'reference',id:'coat-proof',checksum:coat(newReview).reference!.checksum}});
  assert.equal(classifyStatementForState(currentNote,state).disposition,'points-to-current-reference');
  // A note without any target is merely recorded.
  assert.equal(classifyStatement(readStatement({text:'门店稍后补充说明'}),[],[]).disposition,'recorded-without-target');
  // An incomplete/unreadable statement cannot even be parsed into an intake.
  assert.throws(()=>JSON.parse(brokenStatementText),SyntaxError);
  assert.throws(()=>readStatement({text:''}),/text field|empty/);
  assert.throws(()=>readStatement({text:'x',pointsTo:{id:'BAD ID'}}),/lower-case identifier/);
});

test('a damaged or irrelevant revision record cannot move the withdrawal',()=>{
  const web=buildDisplayList(oldReview,webChannel,{id:'web'});
  const state=createBoardState(web,evaluateList(newReview,web));
  assert.throws(()=>JSON.parse(brokenRevisionText),SyntaxError);
  const record=readRevisionRecord(revisionRecord);
  const disposition=classifyRevision(record,web.products.map(p=>p.id));
  assert.equal(disposition.disposition,'recorded-no-evidentiary-effect');
  assert.equal(disposition.restores,false);
  const updated=registerIntake(state,{kind:'revision',digest:'b'.repeat(64),disposition});
  assert.equal(loadBoardState(updated).intake.length,1);
  assert.equal(boardSummary(loadBoardState(updated)).withdrawnOpen,1);
  assert.throws(()=>readRevisionRecord({product:'COAT',revision:'sample-b'}),/lower-case identifier/);
  assert.throws(()=>classifyRevision(readRevisionRecord(revisionRecord),['scarf']),/absent from the display list/);
});

test('a backup image archived and rechecked does not restore until explicitly confirmed',()=>{
  const web=buildDisplayList(oldReview,webChannel,{id:'web'});
  const state=createBoardState(web,evaluateList(newReview,web));

  // The backup is admitted in the replacement evidence archive and passes itself.
  const replacementCard=coat(replaceReview).images.find(image=>image.id==='coat-replace')!;
  assert.equal(replacementCard.state,'valid');
  assert.equal(replacementCard.areas.every(a=>a.outcome==='match'),true);

  // Re-checking the OLD saved list against the archive that contains the backup
  // still pins coat-hero: the old position is not auto-restored.
  const stillPinned=evaluateList(replaceReview,web);
  assert.deepEqual(stillPinned.withdrawals.map(v=>v.listedImage.id),['coat-hero']);

  // Confirmation gates: unknown image, the failing old hero, duplicate/empty matches.
  assert.throws(()=>confirmReplacement(replaceReview,web,state,'missing-image'),/not admitted/);
  assert.throws(()=>confirmReplacement(replaceReview,web,state,'coat-hero'),/unresolved review findings/);

  const confirmed=confirmReplacement(replaceReview,web,state,'coat-replace');
  assert.equal(confirmed.entry.kind,'confirmed-replacement');
  assert.equal(confirmed.entry.withdrawn.image,'coat-hero');
  assert.equal(confirmed.entry.replacement.image,'coat-replace');
  assert.equal(confirmed.entry.confirmation,'explicit-command');
  assert.ok(confirmed.state.seal!==state.seal);
  // The historical list document is untouched; the new list version supersedes it.
  assert.equal(web.seal,buildDisplayList(oldReview,webChannel,{id:'web'}).seal);
  assert.equal(confirmed.nextList.generation,2);
  assert.equal(confirmed.nextList.supersedes,web.seal);
  assert.deepEqual(confirmed.nextList.products[0]!.slots.map(s=>s.image),['coat-replace']);
  assert.deepEqual(confirmed.nextList.products[1]!.slots.map(s=>s.image),['scarf-hero']);

  const summary=boardSummary(confirmed.state);
  assert.equal(summary.withdrawnOpen,0);
  assert.equal(summary.replaced,1);
  assert.equal(summary.continued,1);
  assert.ok(summary.allWithdrawalsResolved);
  assert.deepEqual(summary.effective.map(s=>[s.product,s.image,s.status]),[
    ['coat','coat-replace','replaced'],['scarf','scarf-hero','continued'],
  ]);
  // The new version is verifiable against the replacement evidence; the old
  // list remains verifiable against the original time-point archive.
  assert.equal(verifyDisplayList(replaceReview,confirmed.nextList).ok,true);
  assert.equal(verifyDisplayList(oldReview,web).ok,true);
  // Re-confirming the same backup is rejected; the ledger keeps one entry.
  assert.throws(()=>confirmReplacement(replaceReview,web,confirmed.state,'coat-replace'),/already been confirmed/);
});

test('the unaffected channel has no open slot and rejects replacement confirmation',()=>{
  const store=buildDisplayList(oldReview,storeChannel,{id:'store'});
  const state=createBoardState(store,evaluateList(newReview,store));
  const summary=boardSummary(state);
  assert.equal(summary.withdrawnOpen,0);
  assert.equal(summary.continued,2);
  assert.ok(summary.allWithdrawalsResolved);
  // There is no withdrawal to attach a replacement to.
  assert.throws(()=>confirmReplacement(replaceReview,store,state,'coat-replace'),/no open hero withdrawal/);
});

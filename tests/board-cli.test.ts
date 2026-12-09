import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { decodeImage } from '../src/media/image.js';
import {
  boardCatalogue, boardNotices, boardPackets, brokenRevisionText, brokenStatementText,
  revisionRecord, staleStatement, storeChannel, webChannel,
} from '../examples/board-stock.js';

interface CliResult { status:number; stdout:string; stderr:string; json:any }

async function workspace(t:TestContext) {
  const root=await mkdtemp(join(tmpdir(),'board-cli-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const p=boardPackets();
  const files:Record<string,string>={
    catalogue:join(root,'catalogue.json'),
    notices:join(root,'notices.json'),
    webChannel:join(root,'web-channel.json'),
    storeChannel:join(root,'store-channel.json'),
    refOld:join(root,'ref-old.pkt'),
    hero:join(root,'hero.pkt'),
    live:join(root,'live.pkt'),
    refNew:join(root,'ref-new.pkt'),
    replacement:join(root,'replacement.pkt'),
    scarfHero:join(root,'scarf-hero.pkt'),
    scarfProof:join(root,'scarf-proof.pkt'),
    archiveOld:join(root,'archive-old.ev'),
    archiveNew:join(root,'archive-new.ev'),
    archiveRep:join(root,'archive-rep.ev'),
    webList:join(root,'web-list.json'),
    storeList:join(root,'store-list.json'),
    webState:join(root,'web-state.json'),
    storeState:join(root,'store-state.json'),
    webListV2:join(root,'web-list-v2.json'),
    noteOld:join(root,'note-old.json'),
    noteBroken:join(root,'note-broken.json'),
    noteDisposition:join(root,'note-disposition.json'),
    revisionOk:join(root,'revision-ok.json'),
    revisionBroken:join(root,'revision-broken.json'),
    revisionDisposition:join(root,'revision-disposition.json'),
    tamperedState:join(root,'tampered-state.json'),
  };
  await writeFile(files.catalogue,JSON.stringify(boardCatalogue));
  await writeFile(files.notices,JSON.stringify(boardNotices));
  await writeFile(files.webChannel,JSON.stringify(webChannel));
  await writeFile(files.storeChannel,JSON.stringify(storeChannel));
  await writeFile(files.refOld,p.oldReference);
  await writeFile(files.hero,p.hero);
  await writeFile(files.live,p.livePhoto);
  await writeFile(files.refNew,p.newReference);
  await writeFile(files.replacement,p.replacement);
  await writeFile(files.scarfHero,p.scarfHero);
  await writeFile(files.scarfProof,p.scarfProof);
  await writeFile(files.noteBroken,brokenStatementText);
  await writeFile(files.revisionBroken,brokenRevisionText);
  await writeFile(files.revisionOk,JSON.stringify(revisionRecord));
  return {root,files,p};
}

function run(args:string[],timeout=15000):CliResult {
  const result=spawnSync(process.execPath,['dist/src/main.js',...args],{encoding:'utf8',timeout});
  if (result.error) {
    throw result.error;
  }
  let json:any=null;
  try {
    json=JSON.parse(result.stdout);
  } catch {
    json=null;
  }
  return {status:result.status??-1,stdout:result.stdout,stderr:result.stderr,json};
}

function ok(args:string[]):any {
  const result=run(args);
  assert.equal(result.status,0,result.stdout+'\n'+result.stderr);
  return result.json;
}

function failed(args:string[],fault:string):any {
  const result=run(args);
  assert.equal(result.status,1,result.stdout+'\n'+result.stderr);
  assert.equal(result.json?.fault,fault,result.stdout);
  return result.json;
}

test('CLI keeps two saved lists at time point one, withdraws one slot on recheck, and governs later evidence',async t=>{
  const {files,p}=await workspace(t);
  const oldChecksum=decodeImage(p.oldReference).fingerprint;

  // Three evidence time points: T1 old reference, T2 updated reference, T3 + backup.
  ok(['archive',files.catalogue,files.notices,files.archiveOld,
    files.refOld,files.hero,files.live,files.scarfHero,files.scarfProof]);
  ok(['archive',files.catalogue,files.notices,files.archiveNew,
    files.refNew,files.hero,files.live,files.scarfHero,files.scarfProof]);
  ok(['archive',files.catalogue,files.notices,files.archiveRep,
    files.refNew,files.hero,files.live,files.replacement,files.scarfHero,files.scarfProof]);

  // The bare shelf command still prints the live decision (back-compatible).
  const live=ok(['shelf',files.archiveOld,files.webChannel]);
  assert.equal(live.outlet,'web');
  assert.deepEqual(live.decisions[0].assets.map((x:any)=>x.id),['coat-hero']);
  const liveStore=ok(['shelf',files.archiveOld,files.storeChannel]);
  assert.deepEqual(liveStore.decisions[0].assets.map((x:any)=>x.id),['coat-live']);

  // Saving the two store-held display lists.
  const savedWeb=ok(['shelf',files.archiveOld,files.webChannel,files.webList]);
  assert.equal(savedWeb.id,'web');
  assert.equal(savedWeb.slots,2);
  const savedStore=ok(['shelf',files.archiveOld,files.storeChannel,files.storeList]);
  assert.equal(savedStore.id,'store');
  assert.equal(savedStore.slots,2);

  // History is independently checkable against the original evidence archive.
  const verifyOldWeb=ok(['verify-list',files.archiveOld,files.webList]);
  assert.equal(verifyOldWeb.ok,true);
  assert.equal(verifyOldWeb.mode,'reconstructed');
  assert.equal(ok(['verify-list',files.archiveOld,files.storeList]).ok,true);
  assert.equal(ok(['list',files.webList]).kind,'display-list');

  // Re-check against T2 with the T1 archive as comparison basis.
  const checkWeb=ok(['check-list',files.archiveNew,files.webList,files.archiveOld]);
  assert.equal(checkWeb.priorSource,ok(['summary',files.archiveOld]).source);
  assert.deepEqual(checkWeb.withdrawals.map((v:any)=>v.listedImage.id),['coat-hero']);
  assert.equal(checkWeb.withdrawals[0].areas.find((a:any)=>a.id==='sleeve').misses,6);
  const checkStore=ok(['check-list',files.archiveNew,files.storeList]);
  assert.deepEqual(checkStore.withdrawals,[]);
  assert.equal(checkStore.kept.find((v:any)=>v.listedImage.id==='coat-live').verdict,'kept');

  // Withdrawal records are written per list; the historical list files are not touched.
  const webWithdraw=ok(['withdraw',files.archiveNew,files.webList,files.webState,files.archiveOld]);
  assert.equal(webWithdraw.withdrawals[0].cause,'area-mismatch');
  assert.match(webWithdraw.withdrawals[0].reasons[0],/sleeve: mismatch \(misses 6\/4/);
  const storeWithdraw=ok(['withdraw',files.archiveNew,files.storeList,files.storeState]);
  assert.deepEqual(storeWithdraw.withdrawals,[]);
  assert.equal(storeWithdraw.kept[0].image,'coat-live');
  assert.equal(ok(['board',files.webState]).withdrawnOpen,1);
  assert.equal(ok(['status',files.storeState]).withdrawnOpen,0);

  const webListBytesBefore=await readFile(files.webList);

  // Late written explanation pointing only at the old reference: classified, no restore.
  await writeFile(files.noteOld,JSON.stringify(staleStatement(oldChecksum)));
  const note=ok(['note',files.webList,files.noteOld,files.noteDisposition]);
  assert.equal(note.disposition,'stale-pinned-reference');
  assert.equal(note.restores,false);
  const noteRecorded=ok(['intake',files.webState,'statement',files.noteOld]);
  assert.equal(noteRecorded.intake.kind,'statement');
  assert.equal(noteRecorded.intake.disposition.disposition,'stale-pinned-reference');

  // Incomplete/unreadable written statement fails closed and writes nothing.
  failed(['note',files.webList,files.noteBroken],'format');
  const brokenNoteResult=run(['note',files.webList,files.noteBroken,files.noteDisposition]);
  assert.equal(brokenNoteResult.status,1);

  // Damaged revision record fails; a valid one is only registered.
  failed(['revision',files.webList,files.revisionBroken],'format');
  const rev=ok(['revision',files.webList,files.revisionOk,files.revisionDisposition]);
  assert.equal(rev.disposition,'recorded-no-evidentiary-effect');
  const revRecorded=ok(['intake',files.webState,'revision',files.revisionOk]);
  assert.equal(revRecorded.intake.kind,'revision');

  const boardAfterIntake=ok(['board',files.webState]);
  assert.equal(boardAfterIntake.intake.length,2);
  assert.equal(boardAfterIntake.withdrawnOpen,1);
  assert.equal(boardAfterIntake.allWithdrawalsResolved,false);

  // The backup is archived and passes on its own, but the old list position stays withdrawn.
  const recheckWithBackup=ok(['check-list',files.archiveRep,files.webList]);
  assert.deepEqual(recheckWithBackup.withdrawals.map((v:any)=>v.listedImage.id),['coat-hero']);

  // Governance gates on the explicit confirmation command.
  failed(['replace',files.archiveRep,files.webList,files.webState,'coat-missing',files.webListV2],'missing');
  failed(['replace',files.archiveRep,files.webList,files.webState,'coat-hero',files.webListV2],'conflict');

  // Explicit confirmed replacement issues the new list version and updates the state ledger.
  const replaced=ok(['replace',files.archiveRep,files.webList,files.webState,'coat-replace',files.webListV2]);
  assert.equal(replaced.replacement.replacement.image,'coat-replace');
  assert.equal(replaced.newList.generation,2);
  assert.equal(replaced.summary.withdrawnOpen,0);
  assert.equal(replaced.summary.replaced,1);
  assert.deepEqual(replaced.summary.effective.map((s:any)=>[s.product,s.image,s.status]),[
    ['coat','coat-replace','replaced'],['scarf','scarf-hero','continued'],
  ]);

  // The original time-point-one list is byte-for-byte preserved and still verifies.
  assert.deepEqual(await readFile(files.webList),webListBytesBefore);
  assert.equal(ok(['verify-list',files.archiveOld,files.webList]).ok,true);
  const verifyV2=ok(['verify-list',files.archiveRep,files.webListV2]);
  assert.equal(verifyV2.ok,true);
  assert.equal(verifyV2.mode,'seal-slots');
  assert.equal(ok(['board',files.webState]).replacements.length,1);

  // Confirming the same backup again is rejected; the ledger is not duplicated.
  failed(['replace',files.archiveRep,files.webList,files.webState,'coat-replace',files.webListV2],'conflict');

  // Tampering with the current state is detected on read.
  const stateText=await readFile(files.webState,'utf8');
  const tampered=JSON.parse(stateText);
  tampered.verdicts[0]!.reasons=['tampered'];
  await writeFile(files.tamperedState,JSON.stringify(tampered));
  failed(['board',files.tamperedState],'conflict');
});

test('CLI verify-list exits 2 when a saved list is checked against unrelated evidence',async t=>{
  const {files}=await workspace(t);
  ok(['archive',files.catalogue,files.notices,files.archiveOld,
    ...[files.refOld,files.hero,files.live,files.scarfHero,files.scarfProof]]);
  ok(['archive',files.catalogue,files.notices,files.archiveNew,
    files.refNew,files.hero,files.live,files.scarfHero,files.scarfProof]);
  ok(['shelf',files.archiveOld,files.webChannel,files.webList]);
  const result=run(['verify-list',files.archiveNew,files.webList]);
  assert.equal(result.status,2);
  assert.equal(result.json.ok,false);
  assert.match(result.json.difference,/coat-hero/);

  // A tampered seal is reported as a verification failure, not a crash.
  const listText=await readFile(files.webList,'utf8');
  const tampered=JSON.parse(listText);
  tampered.seal='0'.repeat(64);
  const tamperDir=await mkdtemp(join(tmpdir(),'board-tamper-'));
  t.after(()=>rm(tamperDir,{recursive:true,force:true}));
  const tamperedPath=join(tamperDir,'tampered-list.json');
  await writeFile(tamperedPath,JSON.stringify(tampered));
  const sealed=run(['verify-list',files.archiveOld,tamperedPath]);
  assert.equal(sealed.status,2);
  assert.equal(sealed.json.difference,'list.seal');
});

test('CLI aliases reach the same list and note workflows',async t=>{
  const {files,p}=await workspace(t);
  ok(['archive',files.catalogue,files.notices,files.archiveOld,
    files.refOld,files.hero,files.live,files.scarfHero,files.scarfProof]);
  const aliasList=join((await mkdtemp(join(tmpdir(),'board-alias-'))),'alias-list.json');
  t.after(()=>rm(dirname(aliasList),{recursive:true,force:true}));
  const saved=ok(['save-list',files.archiveOld,files.webChannel,aliasList]);
  assert.equal(saved.id,'web');
  assert.equal(ok(['list-verify',files.archiveOld,aliasList]).ok,true);
  const oldChecksum=decodeImage(p.oldReference).fingerprint;
  await writeFile(files.noteOld,JSON.stringify(staleStatement(oldChecksum)));
  const viaAlias=ok(['statement',aliasList,files.noteOld]);
  assert.equal(viaAlias.disposition,'stale-pinned-reference');
  const recalled=ok(['withdraw-list',files.archiveOld,aliasList,files.webState]);
  assert.equal(recalled.output,files.webState);
  assert.equal(ok(['current',files.webState]).kind,'board-summary');
});

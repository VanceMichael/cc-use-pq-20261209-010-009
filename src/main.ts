import { checkNumber, checksum, EvidenceError } from './media/bytes.js';
import { archiveIndex, collect, MAX_ARCHIVE_BYTES, MAX_FORM_BYTES, openCollection } from './media/collection.js';
import { drawFixture, writePpm } from './media/editor.js';
import { decodeImage, encodeImage, MAX_IMAGE_BYTES, sectionLengths } from './media/image.js';
import { crop } from './media/raster.js';
import { boundedFile, outputFile, readJson, textFile } from './desk/files.js';
import { compareReports } from './review/changes.js';
import { arrangeShelf, releaseSummary, traceImage } from './review/shelves.js';
import { displayCards, productCard, reviewCatalogue } from './review/decision.js';
import { comparisonCard, issueList, nextActions } from './desk/diagnostic.js';
import { issueRelease, patchPreview, sampleImage, verifyRelease, verifyReview, verifySameEvidence } from './desk/proof.js';
import {
  boardSummary, buildDisplayList, classifyRevision, classifyStatementForState,
  classifyStatement, confirmReplacement, createBoardState, evaluateList,
  listReferencePins, loadBoardState, readDisplayList, readRevisionRecord,
  readStatement, registerIntake, verifyDisplayList, type BoardState,
} from './review/board.js';

const commands=[
  'pack EDITABLE IMAGE','inspect IMAGE','layout IMAGE',
  'preview IMAGE PPM [X Y WIDTH HEIGHT]','sample IMAGE X Y [X Y ...]',
  'patch ORIGINAL CANDIDATE PPM X Y WIDTH HEIGHT',
  'archive CATALOGUE NOTICES EVIDENCE [IMAGE ...]','index EVIDENCE',
  'audit EVIDENCE REPORT','verify EVIDENCE REPORT','product EVIDENCE PRODUCT',
  'area EVIDENCE PRODUCT IMAGE AREA','actions EVIDENCE','issues EVIDENCE',
  'display EVIDENCE','trace EVIDENCE IMAGE','shelf EVIDENCE CHANNEL [LIST]','summary EVIDENCE','compare OLD-EVIDENCE NEW-EVIDENCE',
  'equivalent OLD-EVIDENCE NEW-EVIDENCE','issue EVIDENCE RELEASE [PRODUCT ...]',
  'recheck EVIDENCE RELEASE',
  'save-list EVIDENCE CHANNEL LIST','verify-list EVIDENCE LIST','show-list LIST',
  'check-list EVIDENCE LIST [OLD-EVIDENCE]',
  'withdraw EVIDENCE LIST STATE [OLD-EVIDENCE]','note LIST NOTE [RECORD]',
  'revision LIST RECORD [OUT]','intake STATE KIND DOC',
  'replace EVIDENCE LIST STATE IMAGE [NEW-LIST]','board STATE',
];

function print(value:unknown):void {
  console.log(JSON.stringify(value,null,2));
}

function coordinate(value:string,label:string,minimum=0):number {
  if (!/^\d+$/.test(value)) {
    throw new EvidenceError('input',`${label} must use decimal digits`);
  }
  return checkNumber(Number(value),label,minimum,256);
}

function box(args:string[]) {
  return {x:coordinate(args[0],'x'),y:coordinate(args[1],'y'),
    width:coordinate(args[2],'width',1),height:coordinate(args[3],'height',1)};
}

async function audit(path:string) {
  const collection=openCollection(await boundedFile(path,MAX_ARCHIVE_BYTES));
  return reviewCatalogue(collection.catalogue,collection.notices,collection.packets);
}

async function images(paths:string[]) {
  checkNumber(paths.length,'image paths',0,96);
  const files=[];
  let budget=MAX_ARCHIVE_BYTES;
  for (const path of paths) {
    const file=await boundedFile(path,Math.min(MAX_IMAGE_BYTES,budget));
    budget-=file.length;
    files.push(file);
  }
  return files;
}

async function editing(command:string,args:string[]):Promise<boolean> {
  if (command==='pack' && args.length===2) {
    const data=encodeImage(drawFixture(await readJson(args[0],MAX_FORM_BYTES)));
    await outputFile(args[1],data);
    print({output:args[1],bytes:data.length});
    return true;
  }
  if ((command==='inspect'||command==='layout') && args.length===1) {
    const source=await boundedFile(args[0],MAX_IMAGE_BYTES);
    if (command==='layout') {
      print(sectionLengths(source));
    } else {
      const {raster,...item}=decodeImage(source);
      print({...item,width:raster.width,height:raster.height});
    }
    return true;
  }
  if (command==='preview' && (args.length===2 || args.length===6)) {
    const image=decodeImage(await boundedFile(args[0],MAX_IMAGE_BYTES));
    const raster=args.length===2 ? image.raster : crop(image.raster,box(args.slice(2)));
    await outputFile(args[1],writePpm(raster));
    print({path:args[1],id:image.id,width:raster.width,height:raster.height,source:image.fingerprint});
    return true;
  }
  if (command==='sample' && args.length>=3 && args.length%2===1) {
    checkNumber((args.length-1)/2,'sample count',1,256);
    const points=[];
    for (let i=1;i<args.length;i+=2) {
      points.push({x:coordinate(args[i],'x'),y:coordinate(args[i+1],'y')});
    }
    print(sampleImage(await boundedFile(args[0],MAX_IMAGE_BYTES),points));
    return true;
  }
  if (command==='patch' && args.length===7) {
    const result=patchPreview(await boundedFile(args[0],MAX_IMAGE_BYTES),
      await boundedFile(args[1],MAX_IMAGE_BYTES),box(args.slice(3)));
    const {difference,...source}=result;
    await outputFile(args[2],writePpm(difference));
    print({...source,path:args[2]});
    return true;
  }
  return false;
}

async function managing(command:string,args:string[]):Promise<boolean> {
  if (command==='archive' && args.length>=3) {
    const catalogue=await readJson(args[0],MAX_FORM_BYTES);
    const notices=await readJson(args[1],MAX_FORM_BYTES);
    const files=await images(args.slice(3));
    reviewCatalogue(catalogue,notices,files);
    const data=collect(catalogue,notices,files);
    await outputFile(args[2],data);
    print({output:args[2],bytes:data.length});
    return true;
  }
  if (command==='index' && args.length===1) {
    print(archiveIndex(await boundedFile(args[0],MAX_ARCHIVE_BYTES)));
    return true;
  }
  if (command==='audit' && args.length===2) {
    const reviewed=await audit(args[0]);
    await outputFile(args[1],textFile(reviewed));
    print({output:args[1],source:reviewed.source,ready:reviewed.ready});
    return true;
  }
  if (command==='verify' && args.length===2) {
    const verified=verifyReview(await audit(args[0]),await readJson(args[1],MAX_ARCHIVE_BYTES));
    print(verified);
    if (!verified.ok) {
      process.exitCode=2;
    }
    return true;
  }
  return false;
}

async function consulting(command:string,args:string[]):Promise<boolean> {
  if (command==='shelf' && (args.length===2 || args.length===3)) {
    const report=await audit(args[0]);
    const ruleInput=await readJson(args[1],MAX_FORM_BYTES);
    if (args.length===2) {
      print(arrangeShelf(report,ruleInput));
      return true;
    }
    const list=buildDisplayList(report,ruleInput);
    await outputFile(args[2],textFile(list));
    print({output:args[2],id:list.id,outlet:list.outlet,seal:list.seal,source:list.source,
      slots:list.products.reduce((count,product)=>count+product.slots.length,0)});
    return true;
  }
  if (command==='trace' && args.length===2) {
    print(traceImage(await audit(args[0]),args[1]));
    return true;
  }
  if (command==='summary' && args.length===1) {
    print(releaseSummary(await audit(args[0])));
    return true;
  }
  if (command==='product' && args.length===2) {
    print(productCard(await audit(args[0]),args[1]));
    return true;
  }
  if (command==='area' && args.length===4) {
    print(comparisonCard(await audit(args[0]),args[1],args[2],args[3]));
    return true;
  }
  if ((command==='display'||command==='issues'||command==='actions') && args.length===1) {
    const report=await audit(args[0]);
    print(command==='display' ? displayCards(report) : command==='issues' ? issueList(report) : nextActions(report));
    return true;
  }
  if ((command==='compare'||command==='equivalent') && args.length===2) {
    const before=await audit(args[0]);
    const after=await audit(args[1]);
    print(command==='compare' ? compareReports(before,after) : verifySameEvidence(before,after));
    return true;
  }
  if (command==='issue' && args.length>=2) {
    const released=issueRelease(await audit(args[0]),args.slice(2));
    await outputFile(args[1],textFile(released));
    print({output:args[1],seal:released.seal,count:released.entries.length});
    return true;
  }
  if (command==='recheck' && args.length===2) {
    const verified=verifyRelease(await audit(args[0]),await readJson(args[1],MAX_FORM_BYTES));
    print(verified);
    if (!verified.ok) {
      process.exitCode=2;
    }
    return true;
  }
  return false;
}

const boardAliases:Record<string,string>={
  'list':'show-list','list-show':'show-list',
  'save-list':'save-list','save-shelf':'save-list','create-list':'save-list','display-list':'save-list',
  'list-verify':'verify-list','verify-shelf-list':'verify-list',
  'recheck-list':'check-list','list-check':'check-list','list-recheck':'check-list',
  'withdraw-list':'withdraw','pull':'withdraw','suspend-list':'withdraw','recall':'withdraw',
  'statement':'note','explain':'note','written-note':'note','add-note':'note',
  'register-note':'note','submit-note':'note','explanation':'note','letter':'note',
  'revision-record':'revision','version-record':'revision','revise-record':'revision',
  'add-revision':'revision','register-revision':'revision',
  'register':'intake','register-intake':'intake',
  'restore':'replace','reinstate':'replace','confirm-replacement':'replace',
  'substitute':'replace','replace-slot':'replace',
  'status':'board','board-status':'board','current-board':'board','shelf-status':'board','current':'board',
};

async function readOptionalState(path:string):Promise<BoardState|null> {
  try {
    return loadBoardState(await readJson(path,MAX_FORM_BYTES));
  } catch (err) {
    if (err instanceof Error && 'code' in err && (err as NodeJS.ErrnoException).code==='ENOENT') {
      return null;
    }
    throw err;
  }
}

async function saveDisplayListCommand(args:string[]):Promise<boolean> {
  if (args.length!==3) {
    return false;
  }
  const report=await audit(args[0]!);
  const ruleInput=await readJson(args[1]!,MAX_FORM_BYTES);
  const list=buildDisplayList(report,ruleInput);
  await outputFile(args[2]!,textFile(list));
  print({output:args[2],id:list.id,outlet:list.outlet,seal:list.seal,source:list.source,
    slots:list.products.reduce((count,product)=>count+product.slots.length,0)});
  return true;
}

async function boardCommands(rawCommand:string,args:string[]):Promise<boolean> {
  const command=boardAliases[rawCommand]??rawCommand;
  if (command==='save-list') {
    return saveDisplayListCommand(args);
  }
  if (command==='verify-list' && args.length===2) {
    const verified=verifyDisplayList(await audit(args[0]),await readJson(args[1],MAX_FORM_BYTES));
    print(verified);
    if (!verified.ok) {
      process.exitCode=2;
    }
    return true;
  }
  if (command==='show-list' && args.length===1) {
    print(readDisplayList(await readJson(args[0],MAX_FORM_BYTES)));
    return true;
  }
  if (command==='check-list' && (args.length===2 || args.length===3)) {
    const report=await audit(args[0]);
    const list=readDisplayList(await readJson(args[1],MAX_FORM_BYTES));
    const before=args.length===3 ? await audit(args[2]) : null;
    print(evaluateList(report,list,before));
    return true;
  }
  if (command==='withdraw' && (args.length===3 || args.length===4)) {
    const report=await audit(args[0]);
    const list=readDisplayList(await readJson(args[1],MAX_FORM_BYTES));
    const before=args.length===4 ? await audit(args[3]) : null;
    const evaluation=evaluateList(report,list,before);
    const previous=await readOptionalState(args[2]);
    const state=createBoardState(list,evaluation,previous);
    await outputFile(args[2],textFile(state));
    print({
      output:args[2],seal:state.seal,listId:state.listId,outlet:state.outlet,
      currentSource:state.currentSource,priorSource:state.priorSource,
      withdrawals:evaluation.withdrawals.map(verdict=>({
        product:verdict.product,role:verdict.role,image:verdict.listedImage.id,
        checksum:verdict.listedImage.checksum,cause:verdict.cause,reasons:verdict.reasons,
        reference:verdict.reference,areas:verdict.areas,
      })),
      kept:evaluation.kept.map(verdict=>({
        product:verdict.product,role:verdict.role,image:verdict.listedImage.id,
        checksum:verdict.listedImage.checksum,reasons:verdict.reasons,reference:verdict.reference,
      })),
    });
    return true;
  }
  if (command==='note' && (args.length===2 || args.length===3)) {
    const list=readDisplayList(await readJson(args[0],MAX_FORM_BYTES));
    const statement=readStatement(await readJson(args[1],MAX_FORM_BYTES));
    const disposition=classifyStatement(statement,listReferencePins(list));
    if (args.length===3) {
      await outputFile(args[2],textFile(disposition));
    }
    print(disposition);
    return true;
  }
  if (command==='revision' && (args.length===2 || args.length===3)) {
    const list=readDisplayList(await readJson(args[0],MAX_FORM_BYTES));
    const record=readRevisionRecord(await readJson(args[1],MAX_FORM_BYTES));
    const disposition=classifyRevision(record,list.products.map(product=>product.id));
    if (args.length===3) {
      await outputFile(args[2],textFile(disposition));
    }
    print(disposition);
    return true;
  }
  if (command==='intake' && args.length===3) {
    const statePath=args[0];
    const kind=args[1];
    const docPath=args[2];
    if (kind!=='statement' && kind!=='revision') {
      throw new EvidenceError('input','intake kind must be statement or revision');
    }
    const state=loadBoardState(await readJson(statePath,MAX_FORM_BYTES));
    const digest=checksum(await boundedFile(docPath,MAX_FORM_BYTES));
    const value=await readJson(docPath,MAX_FORM_BYTES);
    let disposition:unknown;
    if (kind==='statement') {
      disposition=classifyStatementForState(readStatement(value),state);
    } else {
      disposition=classifyRevision(readRevisionRecord(value),
        [...new Set(state.verdicts.map(verdict=>verdict.product))]);
    }
    const updated=registerIntake(state,{kind,digest,disposition});
    await outputFile(statePath,textFile(updated));
    print({output:statePath,seal:updated.seal,intake:updated.intake[updated.intake.length-1]});
    return true;
  }
  if (command==='replace' && (args.length===4 || args.length===5)) {
    const report=await audit(args[0]);
    const list=readDisplayList(await readJson(args[1],MAX_FORM_BYTES));
    const state=loadBoardState(await readJson(args[2],MAX_FORM_BYTES));
    const {state:updated,entry,nextList}=confirmReplacement(report,list,state,args[3]!);
    await outputFile(args[2],textFile(updated));
    let newList:null|{output:string;seal:string;generation:number}=null;
    if (args.length===5) {
      await outputFile(args[4],textFile(nextList));
      newList={output:args[4],seal:nextList.seal,generation:nextList.generation};
    }
    print({output:args[2],seal:updated.seal,replacement:entry,newList,summary:boardSummary(updated)});
    return true;
  }
  if (command==='board' && args.length===1) {
    const state=loadBoardState(await readJson(args[0],MAX_FORM_BYTES));
    print(boardSummary(state));
    return true;
  }
  return false;
}

async function main([command,...args]:string[]) {
  if (!command || command==='--help') {
    print({usage:'npm start -- COMMAND',commands});
    return;
  }
  if (await editing(command,args) || await managing(command,args) || await consulting(command,args) ||
      await boardCommands(command,args)) {
    return;
  }
  throw new EvidenceError('input','unknown command or incorrect argument count');
}

void main(process.argv.slice(2)).catch((err:unknown)=>{
  print(err instanceof EvidenceError ? {fault:err.fault,error:err.message,offset:err.position}
    : {fault:'io',error:err instanceof Error ? err.message : String(err)});
  process.exitCode=1;
});

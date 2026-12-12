const assert=require('node:assert/strict');
const {MongoClient}=require('mongoose').mongo;
const {permitConnectorDispatch,recordConnectorOutcome}=require('../services/outreach/outreachConnectorGate');
const {dispatchReviewedDraft}=require('../services/outreach/outreachConnectorDispatch');
const enabled={_id:'WF-0065',operatorEnabled:true,liveEnabled:true,scheduleEnabled:true};
const disabled={_id:'WF-0065',operatorEnabled:false,liveEnabled:false,scheduleEnabled:false};
const action={actionKey:'WF-0065:INITIAL:synthetic',companyId:'synthetic.example',mailbox:'team@synthetic.example',type:'initial',approvedDraftId:'fixture-draft'};
const draft={id:action.approvedDraftId,to:[action.mailbox],cc:[],bcc:[]};
test('safe connector dispatch against isolated Mongo collections',async()=>{
const uri=process.env.MONGO_URI;
assert.match(uri, /^mongodb:\/\/(?:127\.0\.0\.1|localhost|test-mongo|gate-mongo):\d{1,5}\//);
const suffix=require('node:crypto').randomBytes(8).toString('hex');
const targetName='atlas_gate_test_'+suffix, legacyName='atlas_gate_legacy_'+suffix;
const client=new MongoClient(uri,{serverSelectionTimeoutMS:6000});
try {
 await client.connect();
 const target=client.db(targetName), legacyDb=client.db(legacyName);
 const legacy={databaseName:'devkofi_outreach',collection:legacyDb.collection.bind(legacyDb)};
 const opts={target,legacy,expectedDatabase:targetName,input:action};
 const ledger=target.collection('outreach_actions'), sup=target.collection('outreach_suppression');
 const company=target.collection('outreach_companies');
 const reserve=()=>ledger.insertOne({_id:action.actionKey,companyId:action.companyId,mailbox:action.mailbox,type:'initial',direction:'outbound',status:'SENDING'});
 await target.collection('outreach_control').insertOne(enabled);
 await legacy.collection('control').insertOne(enabled);
 await company.insertOne({_id:action.companyId,name:'Synthetic Alias Ltd',aliases:['Known Alias'],contact:{mailbox:action.mailbox}});
 await reserve();
 assert.equal((await permitConnectorDispatch(opts)).reason,'writer_not_exclusive');
 await legacy.collection('control').replaceOne({_id:'WF-0065'},disabled);
 assert.equal((await permitConnectorDispatch({...opts,expectedDatabase:'other'})).reason,'wrong_database');
 await sup.insertOne({_id:'company:old.example',scope:'company',reason:'removed_by_admin',identity:{aliases:['known alias']}});
 let calls=0;
 const flow={
   action, reviewedDraft:draft, permit:()=>permitConnectorDispatch(opts),
   sendApprovedDraft:async()=>{calls++;return {messageId:'fixtureMessage',threadId:'fixtureThread'};},
   settle:(_action,outcome)=>recordConnectorOutcome({...opts,outcome})
 };
 assert.equal((await dispatchReviewedDraft(flow)).sent,false);
 assert.equal(calls,0);
 await sup.deleteOne({_id:'company:old.example'});
 await company.updateOne({_id:action.companyId},{$set:{'removed.at':new Date()}});
 assert.equal((await permitConnectorDispatch(opts)).reason,'company_removed');
 await company.updateOne({_id:action.companyId},{$unset:{'removed.at':''}});
 assert.equal((await dispatchReviewedDraft({...flow,reviewedDraft:{...draft,to:['wrong@example.test']}})).sent,false);
 assert.equal(calls,0);
 let clock=1;
 const stale=await dispatchReviewedDraft({...flow,now:()=>{clock+=30000;return clock;}});
 assert.equal(stale.sent,false);
 assert.equal(calls,0);
 assert.equal((await permitConnectorDispatch(opts)).reason,'not_reserved_or_already_dispatched');
 await ledger.deleteOne({_id:action.actionKey});await reserve();
 const withRace=Object.create(target);
 withRace.collection=(name)=>{
   const c=target.collection(name);
   if(name!=='outreach_actions')return c;
   return {findOneAndUpdate:async(...p)=>{
     const r=await c.findOneAndUpdate(...p);
     await sup.insertOne({_id:'late',scope:'mailbox',reason:'opt_out',value:action.mailbox});
     return r;
   }};
 };
 assert.equal((await dispatchReviewedDraft({...flow,permit:()=>permitConnectorDispatch({...opts,target:withRace})})).sent,false);
 assert.equal(calls,0);
 await sup.deleteOne({_id:'late'});
 assert.equal((await permitConnectorDispatch(opts)).reason,'not_reserved_or_already_dispatched');
 await ledger.deleteOne({_id:action.actionKey});await reserve();
 const outcomes=await Promise.all([dispatchReviewedDraft(flow),dispatchReviewedDraft(flow)]);
 assert.equal(outcomes.filter(x=>x.sent).length,1);assert.equal(calls,1);
 const row=await ledger.findOne({_id:action.actionKey});
 assert.equal(row.status,'SENT');assert.equal(row.gmail.threadId,'fixtureThread');
 assert.equal((await permitConnectorDispatch(opts)).reason,'not_reserved_or_already_dispatched');
 await ledger.deleteOne({_id:action.actionKey});await reserve();
 const unknown=await dispatchReviewedDraft({...flow,sendApprovedDraft:async()=>{throw Error('ambiguous provider result');}});
 assert.equal(unknown.reconciliationNeeded,true);
 assert.equal((await ledger.findOne({_id:action.actionKey})).status,'UNKNOWN');
 assert.equal((await permitConnectorDispatch(opts)).reason,'not_reserved_or_already_dispatched');
 console.log('Connector handoff passed: exclusive writer, company alias, removal, wrong draft, stale permit, late block, one dispatch, linked receipt, uncertain send, no retries. No real send.');
}finally {
 if(client.db(targetName).databaseName===targetName) await client.db(targetName).dropDatabase();
 if(client.db(legacyName).databaseName===legacyName) await client.db(legacyName).dropDatabase();
 await client.close();
}
},30000);

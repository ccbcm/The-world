import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const source=readFileSync(new URL('../../functions/api/[[path]].js',import.meta.url),'utf8');
const {onRequest}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
const sql=new DatabaseSync(':memory:');sql.exec(readFileSync(new URL('./account-schema.sql',import.meta.url),'utf8'));
const DB={prepare(query){return {bind(...args){const q=sql.prepare(query);return {first:async()=>q.get(...args),all:async()=>({results:q.all(...args)}),run:async()=>q.run(...args)};}};}};
DB.batch=async statements=>{sql.exec('BEGIN');try{const results=[];for(const st of statements)results.push(await st.run());sql.exec('COMMIT');return results;}catch(e){sql.exec('ROLLBACK');throw e;}};
const env={DB,GITHUB_CLIENT_ID:'test',GITHUB_CLIENT_SECRET:'test'};
const digest=s=>createHash('sha256').update(s).digest('hex');
for(const [id,token] of [['alice','a'.repeat(64)],['bob','b'.repeat(64)]]){sql.prepare('INSERT INTO users VALUES(?,?,?,?)').run(id,id,id,Date.now());sql.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest(token),id,Date.now()+60000);}
async function req(path,method='GET',token='',body,origin='https://ccbcm.net'){const headers={Origin:origin,'Content-Type':'application/json'};if(token)headers.Cookie='__Host-ccbcm-session='+token;return onRequest({env,request:new Request('https://ccbcm.net/api/'+path,{method,headers,...(body?{body:JSON.stringify(body)}:{})})});}
assert.equal((await req('downloads')).status,401);
assert.equal((await req('downloads','POST','a'.repeat(64),{id:'waves'})).status,404);
assert.equal((await req('downloads','POST','a'.repeat(64),{id:'blue'},'https://evil.example')).status,403);
assert.equal((await req('downloads','POST','a'.repeat(64),{id:'invalid'})).status,404);
assert.equal((await req('downloads','POST','a'.repeat(64),{id:'blue',user_id:'bob'})).status,200);
assert.equal((await req('downloads','POST','a'.repeat(64),{id:'blue'})).status,200);
assert.deepEqual((await (await req('downloads','GET','a'.repeat(64))).json()).items.map(x=>x.id),['blue']);
assert.equal((await (await req('downloads','GET','b'.repeat(64))).json()).items.length,0);
// Persistent profiles and private favorites use the session identity, never a supplied user_id.
const A='a'.repeat(64), B='b'.repeat(64);
assert.equal((await req('downloads','DELETE',B,{id:'blue'})).status,200);
assert.equal((await (await req('downloads','GET',A)).json()).items.length,1);
assert.equal((await req('downloads','DELETE',A,{id:'blue'},'https://evil.example')).status,403);
assert.equal((await req('downloads','DELETE','',{id:'blue'})).status,401);
assert.equal((await req('downloads','POST',A,{id:'lines'})).status,200);
assert.equal((await req('downloads','DELETE',A,{id:'lines'})).status,200);
assert.deepEqual((await (await req('downloads','GET',A)).json()).items.map(x=>x.id),['blue']);

assert.equal((await req('profile','PUT',A,{name:'小风景',bio:'喜欢海面',avatar:'sea',user_id:'bob'})).status,200);
assert.equal((await (await req('profile','GET',A)).json()).profile.name,'小风景');
assert.equal((await (await req('profile','GET',B)).json()).profile.name,'bob');
assert.equal((await req('profile','PUT',A,{name:'x',bio:'',avatar:'https://evil.example'})).status,400);
assert.equal((await req('profile','PUT',A,{name:'x'.repeat(41),bio:'',avatar:'sea'})).status,400);
assert.equal((await req('profile','PUT',A,{name:'x',bio:'',avatar:'sea'},'https://evil.example')).status,403);
assert.equal((await req('profile')).status,401);
assert.equal((await req('favorites')).status,401);
assert.equal((await req('favorites','POST',A,{id:'lines',user_id:'bob'})).status,200);
assert.equal((await req('favorites','POST',A,{id:'lines'})).status,200);
assert.deepEqual((await (await req('favorites','GET',A)).json()).items.map(x=>x.id),['lines']);
assert.deepEqual((await (await req('favorites','GET',B)).json()).items,[]);
assert.equal((await req('favorites','DELETE',B,{id:'lines'})).status,200);
assert.equal((await (await req('favorites','GET',A)).json()).items.length,1);
assert.equal((await req('favorites','DELETE',A,{id:'lines'},'https://evil.example')).status,403);
assert.equal((await req('favorites','POST',A,{id:'missing'})).status,400);
assert.equal((await req('avatar','PUT',A,{image:'data:image/svg+xml;base64,AAAA'})).status,400);
assert.equal((await req('avatar','PUT',A,{image:'data:image/jpeg;base64,AAAA'})).status,400);
assert.equal((await req('avatar','PUT','',{image:'x'})).status,401);
const avatarImage='data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAACAAIDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDQooor0jgP/9k=';
assert.equal((await req('avatar','PUT',A,{image:avatarImage})).status,200);
assert.equal((await (await req('profile','GET',A)).json()).profile.avatarUrl,avatarImage);
assert.equal((await (await req('profile','GET',B)).json()).profile.customAvatar,false);
assert.equal((await req('avatar','PUT',A,{image:avatarImage},'https://evil.example')).status,403);
const publicProfile=await (await req('people/alice')).json();
assert.equal(publicProfile.profile.name,'小风景');
assert.deepEqual(Object.keys(publicProfile.profile).sort(),['avatar','avatarUrl','bio','customAvatar','login','name']);
assert.equal((await req('people/missing')).status,404);
assert.equal((await req('favorites','DELETE',A,{id:'lines'})).status,200);
assert.equal((await (await req('favorites','GET',A)).json()).items.length,0);
assert.deepEqual((await (await req('downloads','GET',A)).json()).items.map(x=>x.id),['blue']);
assert.equal((await req('storage')).status,401);
assert.equal((await req('storage','GET',A)).status,503);
let storageReads=0;env.CREATOR_ASSETS={head:async()=>{storageReads++;return null;}};
assert.deepEqual(await (await req('storage','GET',A)).json(),{ready:true});assert.equal(storageReads,1);
delete env.CREATOR_ASSETS;
// New logins are consumers until the owner approves their application.
assert.equal((await (await req('account','GET',A)).json()).creator.status,'none');
assert.equal((await req('videos','POST',A,{})).status,403);
assert.equal((await req('videos/'+'1'.repeat(64),'PATCH',A,{})).status,403);
assert.equal((await req('drafts','POST',A,{title:'x',description:''})).status,403);
assert.equal((await req('creator-application','POST','',{note:'作品'})).status,401);
assert.equal((await req('creator-application','POST',A,{note:'原创动态壁纸'},'https://evil.example')).status,403);
assert.equal((await req('creator-application','POST',A,{note:'原创动态壁纸',status:'approved'})).status,200);
assert.equal((await (await req('account','GET',A)).json()).creator.status,'pending');
assert.equal((await req('creator-application','POST',A,{note:'重复'})).status,409);
assert.equal((await req('creator-applications','GET',B)).status,403);
assert.equal((await req('creator-applications/alice','POST',A,{status:'approved',reason:''})).status,403);
const ownerToken='c'.repeat(64);sql.prepare('INSERT INTO users VALUES(?,?,?,?)').run('owner','owner','owner',Date.now());sql.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest(ownerToken),'owner',Date.now()+60000);env.ADMIN_GITHUB_ID='owner';
assert.deepEqual((await (await req('creators')).json()).items.map(x=>x.login),['owner']);
assert.equal((await req('creator-applications/alice','POST',ownerToken,{status:'rejected',reason:''})).status,400);
assert.equal((await req('creator-applications/alice','POST',ownerToken,{status:'rejected',reason:'请补充作品介绍'})).status,200);
assert.equal((await req('videos','POST',A,{})).status,403);
assert.equal((await req('creator-application','POST',A,{note:'补充作品链接'})).status,200);
assert.equal((await req('creator-applications/alice','POST',ownerToken,{status:'approved',reason:''})).status,200);
assert.equal((await req('creator-applications/alice','POST',ownerToken,{status:'approved',reason:''})).status,409);
assert.equal((await (await req('account','GET',A)).json()).creator.status,'approved');
assert.equal((await req('creator-application','POST',B,{note:'测试第二位作者'})).status,200);
assert.equal((await req('creator-applications/bob','POST',ownerToken,{status:'approved',reason:''})).status,200);
const directory=(await (await req('creators')).json()).items;assert.deepEqual(directory.map(x=>x.login),['owner','alice','bob']);assert.ok(directory.every(x=>x.publishedCount===0));assert.ok(directory.every(x=>!('note' in x)&&!('reason' in x)&&!('id' in x)));
delete env.ADMIN_GITHUB_ID;
const draft=await (await req('drafts','POST',A,{title:'私有草稿',description:'仅作者可见',user_id:'bob'})).json();
assert.equal((await (await req('drafts','GET',A)).json()).items.length,1);
assert.equal((await (await req('drafts','GET',B)).json()).items.length,0);
assert.equal((await req('drafts','POST',B,{id:draft.id,title:'覆盖',description:''})).status,404);
assert.equal((await req('drafts','POST',A,{id:draft.id,title:'已更新',description:''})).status,200);
assert.equal((await (await req('drafts','GET',A)).json()).items.length,1);
assert.equal((await req('drafts')).status,401);

const objects=new Map();env.CREATOR_ASSETS={put:async(k,bytes)=>{objects.set(k,bytes);},get:async(k,options={})=>{const bytes=objects.get(k);if(!bytes)return null;return {body:options.range?bytes.slice(options.range.offset,options.range.offset+options.range.length):bytes};},delete:async k=>objects.delete(k)};
const mp4=readFileSync(new URL('../../gallery/media/blue.mp4',import.meta.url));
const meta={title:'视频测试',size:mp4.length,sha256:digest(mp4)};
assert.equal((await req('videos')).status,401);
assert.equal((await req('videos','POST',A,{...meta,size:201*1024*1024})).status,400);
let reservation=await req('videos','POST',A,meta);assert.equal(reservation.status,200);const vid=(await reservation.json()).id;
assert.equal((await (await req('videos','GET',B)).json()).items.length,0);
assert.equal((await req('videos/'+vid,'PATCH',B,{title:'盗改',description:''})).status,404);
async function upload(id,bytes=mp4,token=A){return onRequest({env,request:new Request('https://ccbcm.net/api/videos/'+id+'/content',{method:'PUT',headers:{Origin:'https://ccbcm.net','Content-Type':'video/mp4',Cookie:'__Host-ccbcm-session='+token},body:bytes})});}
assert.equal((await upload(vid,mp4,B)).status,404);
assert.equal((await upload(vid,mp4.subarray(0,100))).status,400);
assert.equal((await (await req('videos','GET',A)).json()).items[0].state,'failed');
assert.equal((await upload(vid)).status,200);assert.equal(objects.size,1);
assert.equal((await upload(vid)).status,200);assert.equal(objects.size,1);
const streamed=await req('videos/'+vid+'/content','GET',A);assert.equal(streamed.status,200);assert.equal(digest(Buffer.from(await streamed.arrayBuffer())),meta.sha256);
const partial=await onRequest({env,request:new Request('https://ccbcm.net/api/videos/'+vid+'/content',{headers:{Cookie:'__Host-ccbcm-session='+A,Range:'bytes=0-99'}})});assert.equal(partial.status,206);assert.equal((await partial.arrayBuffer()).byteLength,100);
assert.equal((await req('videos/'+vid+'/submit','POST',A)).status,200);
assert.equal((await req('videos/'+vid,'PATCH',A,{title:'修改',description:''})).status,409);

assert.equal((await req('moderation')).status,401);
assert.equal((await req('moderation','GET',B)).status,403);
env.ADMIN_GITHUB_ID='bob';
assert.equal((await (await req('account','GET',B)).json()).reviewer,true);
assert.equal((await (await req('account','GET',A)).json()).reviewer,false);
assert.equal((await (await req('moderation','GET',B)).json()).items.length,1);
assert.equal((await req('moderation/'+vid+'/content','GET',B)).status,200);
assert.equal((await req('moderation/'+vid,'POST',A,{decision:'approve',reason:''})).status,403);
assert.equal((await req('moderation/'+vid,'POST',B,{decision:'reject',reason:''})).status,400);
assert.equal((await req('moderation/'+vid,'POST',B,{decision:'reject',reason:'请补充简介'})).status,200);
assert.equal((await (await req('videos','GET',A)).json()).items[0].review_reason,'请补充简介');
assert.equal((await req('videos/'+vid+'/submit','POST',A)).status,200);
assert.equal((await req('moderation/'+vid,'POST',B,{decision:'approve',reason:''},'https://evil.example')).status,403);
assert.equal((await req('moderation/'+vid,'POST',B,{decision:'approve',reason:''})).status,200);
assert.equal((await req('moderation/'+vid,'POST',B,{decision:'reject',reason:'重复'})).status,409);
assert.equal((await (await req('videos','GET',A)).json()).items[0].state,'approved');
assert.equal((await req('videos/'+vid,'PATCH',A,{title:'绕过审核',description:''})).status,409);
assert.equal((await req('videos/'+vid+'/content','GET',A)).status,200);
assert.equal((await req('videos/'+vid+'/content')).status,401);

assert.equal((await (await req('published-videos')).json()).items.length,0);
assert.equal((await req('published-videos/'+vid+'/content')).status,404);
assert.equal((await req('published-videos/'+vid+'/manifest')).status,404);
assert.equal((await req('videos/'+vid+'/publish','POST',B)).status,404);
assert.equal((await req('videos/'+vid+'/publish','POST',A)).status,200);
assert.equal((await (await req('published-videos')).json()).items.length,1);
assert.equal((await req('published-videos/'+vid+'/content')).status,200);
assert.equal((await (await req('published-videos/'+vid+'/manifest')).json()).sha256,meta.sha256);
assert.equal((await req('downloads','POST',B,{id:vid})).status,200);
assert.equal((await req('reports','POST','',{id:vid,reason:'测试'})).status,401);
assert.equal((await req('reports','POST',A,{id:vid,reason:''})).status,400);
assert.equal((await req('reports','POST',A,{id:vid,reason:'测试原因'})).status,200);
assert.equal((await req('reports','POST',A,{id:vid,reason:'重复'})).status,409);
assert.equal((await req('moderation/reports','GET',A)).status,403);
const report=(await (await req('moderation/reports','GET',B)).json()).items[0];
assert.equal(report.reason,'测试原因');
assert.equal((await req('moderation/reports','POST',B,{id:report.id})).status,200);
assert.equal((await req('moderation/reports','POST',B,{id:report.id})).status,409);

assert.equal((await req('favorites','POST',B,{id:vid})).status,200);
assert.equal((await req('videos/'+vid,'PATCH',A,{title:'不能直接修改',description:''})).status,409);
assert.equal((await req('moderation/'+vid,'POST',A,{decision:'unlist',reason:'越权'})).status,403);
assert.equal((await req('moderation/'+vid,'POST',B,{decision:'unlist',reason:''})).status,400);
assert.equal((await req('moderation/'+vid,'POST',B,{decision:'unlist',reason:'需要修改'})).status,200);
assert.equal((await (await req('videos','GET',A)).json()).items[0].review_reason,'需要修改');
assert.equal((await req('published-videos/'+vid+'/content')).status,404);
assert.equal((await req('published-videos/'+vid+'/manifest')).status,404);
assert.equal((await req('videos/'+vid+'/publish','POST',A)).status,409);
assert.equal((await req('videos/'+vid+'/submit','POST',A)).status,200);
assert.equal((await req('videos/'+vid,'DELETE',B)).status,404);
assert.equal((await req('videos/'+vid,'DELETE',A)).status,200);assert.equal(objects.size,0);
assert.equal(sql.prepare('SELECT n FROM video_upload_daily WHERE user_id=?').get('alice').n,1);
sql.prepare('UPDATE video_upload_daily SET n=20 WHERE user_id=?').run('alice');assert.equal((await req('videos','POST',A,meta)).status,429);
const invalid=Buffer.alloc(100);const bad=(await (await req('videos','POST',B,{title:'伪视频',size:100,sha256:digest(invalid)})).json()).id;assert.equal((await upload(bad,invalid,B)).status,400);assert.equal(objects.size,0);
await (await import('./test-media.mjs')).testMedia({env,req,sql,digest,A,B,onRequest});
await (await import('./test-hd-covers.mjs')).testCovers({env,req,sql,digest,A,B,onRequest});
assert.equal((await req('logout','POST','a'.repeat(64))).status,200);
assert.equal((await req('downloads','GET','a'.repeat(64))).status,401);
const login=await req('auth/github');assert.equal(login.status,302);const auth=new URL(login.headers.get('Location'));assert.equal(auth.origin,'https://github.com');assert.equal(auth.searchParams.get('scope'),'read:user user:email');assert.ok(login.headers.get('Set-Cookie').includes('HttpOnly; Secure; SameSite=Lax'));
assert.equal((await req('auth/callback?code=x&state=wrong')).headers.get('Location'),'https://ccbcm.net/?login=failed#downloads');
// Exercise the complete handlers with synthetic GitHub responses and a real SQLite DB.
const origin='https://ccbcm.net';
const originalFetch=globalThis.fetch;
async function github(id,login,email,verified=true){
  const state='d'.repeat(64);
  globalThis.fetch=async url=>{
    if(url==='https://github.com/login/oauth/access_token')return Response.json({access_token:'test'});
    if(url==='https://api.github.com/user')return Response.json({id,login,name:login});
    if(url==='https://api.github.com/user/emails')return email===null?new Response('',{status:503}):
      Response.json([{email,verified,primary:true},{email:'secondary@example.com',verified:true,primary:false}]);
    throw Error('unexpected URL');
  };
  try{
    const request=new Request(origin+'/api/auth/callback?code=test&state='+state,{headers:{Cookie:'__Host-ccbcm-state='+state}});
    return await onRequest({request,env});
  }finally{globalThis.fetch=originalFetch;}
}
let counter=0;
async function emailLogin(email){
  const now=Date.now(),code=String(100000+counter++);
  sql.prepare('INSERT INTO email_codes(id,email,code_hash,expires_at,created_at) VALUES(?,?,?,?,?)')
    .run(code,email.trim().toLowerCase(),digest(code),now+60000,now);
  return req('auth/email/verify','POST','',{email,code});
}
function session(response){
  assert.equal(response.headers.get('Location'),origin+'/#downloads');
  return response.headers.get('Set-Cookie').match(/__Host-ccbcm-session=([a-f0-9]{64})/)[1];
}
async function who(token){return (await (await req('account','GET',token)).json()).user?.id;}
await req('auth/email/verify','POST','',{email:'init@example.com',code:'000000'});
env.ADMIN_GITHUB_ID='5001';
sql.exec(`INSERT INTO users VALUES('5001','legacy','Original',0);
  INSERT INTO profiles VALUES('5001','原昵称','原简介','sea');
  INSERT INTO favorites VALUES('5001','cat',1);
  INSERT INTO downloads VALUES('5001','blue',2);
  INSERT INTO creator_videos(id,user_id,title,size,sha256,state,created_at,updated_at)
    VALUES('sample','5001','原作品',100,'test','published',1,1);`);
const temp=session(await emailLogin('legacy@example.com'));
assert.match(await who(temp),/^email:/);
const gh=session(await github(5001,'legacy','Legacy@Example.com'));
assert.equal(await who(temp),undefined);
const mail=session(await emailLogin('  LEGACY@example.com '));
for(const token of [gh,mail]){
  assert.equal(await who(token),'5001');
  assert.equal((await (await req('account','GET',token)).json()).reviewer,true);
  assert.equal((await (await req('profile','GET',token)).json()).profile.name,'原昵称');
  assert.deepEqual((await (await req('library','GET',token)).json()).items.map(w=>w.id),['cat','blue']);
  assert.equal((await (await req('videos','GET',token)).json()).items[0].title,'原作品');
}
assert.equal(sql.prepare("SELECT count(*) n FROM users WHERE login='legacy'").get().n,1);
assert.equal(sql.prepare("SELECT name FROM users WHERE id='5001'").get().name,'Original');
assert.equal(await who(session(await github(5001,'legacy',null))),'5001');
assert.equal(await who(session(await emailLogin('legacy@example.com'))),'5001');
const newId=await who(session(await emailLogin('first@example.com')));
assert.equal(await who(session(await github(5002,'first','first@example.com'))),newId);
assert.equal(await who(session(await emailLogin('first@example.com'))),newId);
assert.equal(await who(session(await github(5003,'unverified','first@example.com',false))),'5003');
assert.equal(sql.prepare("SELECT count(*) n FROM email_accounts WHERE email='secondary@example.com'").get().n,0);
assert.equal(await who(session(await github(5004,'fresh','fresh@example.com'))),'5004');
assert.equal(await who(session(await emailLogin('fresh@example.com'))),'5004');
assert.match((await github(5005,'another','legacy@example.com')).headers.get('Location'),/identity_conflict/);
assert.equal(await who(session(await emailLogin('legacy@example.com'))),'5001');
assert.equal(await who(session(await github(5002,'first','changed@example.com'))),newId);
assert.notEqual(await who(session(await emailLogin('first@example.com'))),newId);
assert.equal(await who(session(await emailLogin('changed@example.com'))),newId);
sql.exec("INSERT INTO users VALUES('5006','independent','Independent',0)");
const separate=session(await emailLogin('separate@example.com'));
const separateId=await who(separate);
assert.equal((await req('favorites','POST',separate,{id:'cat'})).status,200);
assert.match((await github(5006,'independent','separate@example.com')).headers.get('Location'),/identity_conflict/);
assert.equal(await who(session(await emailLogin('separate@example.com'))),separateId);
assert.deepEqual((await (await req('favorites','GET',separate)).json()).items.map(x=>x.id),['cat']);
sql.prepare('INSERT INTO email_codes(id,email,code_hash,expires_at,created_at) VALUES(?,?,?,?,?)')
  .run('once','fresh@example.com',digest('812345'),Date.now()+60000,Date.now());
const both=await Promise.all([1,2].map(()=>req('auth/email/verify','POST','',{email:'fresh@example.com',code:'812345'})));
assert.deepEqual(both.map(r=>r.status).sort(),[302,400]);
sql.exec("DELETE FROM email_accounts WHERE user_id='5004'");
assert.equal(await who(session(await emailLogin('fresh@example.com'))),'5004');
console.log('PASS: legacy GitHub, verified primary, email-first, no identity overwrite, session revocation, private data preservation');
sql.prepare('UPDATE sessions SET expires_at=0').run();assert.equal((await req('downloads','GET','b'.repeat(64))).status,401);
assert.equal((await (await onRequest({env:{},request:new Request('https://ccbcm.net/api/account')})).json()).ready,false);
console.log('PASS: profile validation/public fields, private favorites/isolation/CSRF,  unauthenticated requests, CSRF, invalid assets, user isolation, duplicate downloads, logout, expiry, OAuth state and unconfigured service');


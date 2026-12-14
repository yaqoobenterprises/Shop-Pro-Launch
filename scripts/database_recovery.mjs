/** Native PostgreSQL backup/restore: includes Auth, private guards and sequence state. Never logs URLs. */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { readFileSync,writeFileSync,existsSync,mkdirSync,chmodSync } from 'node:fs';
const [mode,file]=process.argv.slice(2);
if(!['backup','restore'].includes(mode)||!file)throw new Error('Usage: node scripts/database_recovery.mjs backup|restore <archive.dump>');
const connection=process.env.SHOP_DATABASE_URL;
if(!connection)throw new Error('SHOP_DATABASE_URL is required.');
const target=new URL(connection);
const digest=path=>createHash('sha256').update(readFileSync(path)).digest('hex');
const run=(cmd,args)=>{
 const docker=process.env.SHOP_PG_DOCKER==='true';
 const command=docker?'docker':cmd;
 const parameters=docker?['run','--rm','--user',`${process.getuid()}:${process.getgid()}`,'--env','PGDATABASE','--mount',`type=bind,source=${path.dirname(path.resolve(file))},target=/backups`,'postgres:17',cmd,...args.map(arg=>arg===file?`/backups/${path.basename(file)}`:arg)]:args;
 const result=spawnSync(command,parameters,{stdio:['ignore','ignore','pipe'],env:{...process.env,PGDATABASE:connection}});if(result.status!==0)throw new Error(`${cmd} failed; credentials and server details omitted. Check target access and PostgreSQL version.`);};
if(mode==='backup'){
 mkdirSync(path.dirname(path.resolve(file)),{recursive:true,mode:0o700});
 if(existsSync(file)||existsSync(`${file}.json`))throw new Error('Backup destination already exists.');
 run('pg_dump',['--format=custom','--no-owner','--no-privileges','--schema=public','--schema=private','--schema=auth','--schema=storage','--exclude-table-data=auth.schema_migrations','--exclude-table-data=storage.migrations','--file',file]);
 chmodSync(file,0o600);
 const metadata={sha256:digest(file),sourceHost:target.hostname,createdAt:new Date().toISOString(),format:'SHOP_PRO_POSTGRES_V1'};
 writeFileSync(`${file}.json`,JSON.stringify(metadata,null,2),{mode:0o600,flag:'wx'});
 run('pg_restore',['--list',file]);
 console.log('Archive and checksum verified. Perform an isolated restore rehearsal before production migration.');
}else{
 const metadata=JSON.parse(readFileSync(`${file}.json`,'utf8'));
 if(metadata.format!=='SHOP_PRO_POSTGRES_V1'||metadata.sha256!==digest(file))throw new Error('Archive integrity check failed.');
 if(target.hostname===metadata.sourceHost||process.env.RESTORE_CONFIRM_HOST!==target.hostname)throw new Error('Restore requires a different, explicitly confirmed target host.');
 if(process.env.RESTORE_EMPTY_PROJECT!=='CONFIRMED')throw new Error('Confirm an empty disposable project with RESTORE_EMPTY_PROJECT=CONFIRMED.');
 run('psql',['-X','-q','-v','ON_ERROR_STOP=1','-c',`DO $check$ DECLARE tab record; occupied boolean; BEGIN
 FOR tab IN SELECT schemaname,tablename FROM pg_tables WHERE schemaname IN ('public','private') OR (schemaname='auth' AND tablename IN ('users','identities')) OR (schemaname='storage' AND tablename IN ('buckets','objects')) LOOP
 EXECUTE format('SELECT EXISTS(SELECT 1 FROM %I.%I LIMIT 1)',tab.schemaname,tab.tablename) INTO occupied;
 IF occupied THEN RAISE EXCEPTION 'Recovery target is populated'; END IF;
 END LOOP; END $check$;`]);
 // No --clean or upsert: populated targets fail rather than losing records. All changes roll back together.
 run('pg_restore',['--data-only','--disable-triggers','--single-transaction','--exit-on-error','--no-owner','--no-privileges',file]);
 console.log('Database recovery committed. Verify counts, RLS, shop access, sequences and opening balances before use.');
}

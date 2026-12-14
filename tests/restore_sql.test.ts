// @vitest-environment node
import {PGlite} from '@electric-sql/pglite';
import {describe,it,expect} from 'vitest';
import {BACKUP_TABLES,createBackupArchive,type BackupTables} from '../scripts/backup_format';
import {buildRestoreSql} from '../scripts/restore_sql';
describe('atomic empty-target recovery',()=>{
 it('restores a checksummed archive, bypasses posting triggers, restores sequence and rejects a populated target',async()=>{
  const db=new PGlite();
  try{
   for(const spec of BACKUP_TABLES){
    const fields=spec.name==='organizations'?'id text PRIMARY KEY':spec.name==='payment_accounts'?'id text PRIMARY KEY,organization_id text REFERENCES organizations(id),balance_paisa bigint':spec.name==='transactions'?'id text PRIMARY KEY,organization_id text REFERENCES organizations(id),account_id text REFERENCES payment_accounts(id),amount_paisa bigint':spec.name==='inventory_documents'?'id text PRIMARY KEY,organization_id text REFERENCES organizations(id),document_number bigint GENERATED ALWAYS AS IDENTITY':`${spec.primaryKey} text${'scopeKey' in spec?`,${spec.scopeKey} text`:''}`;
    await db.exec(`CREATE TABLE public."${spec.name}"(${fields})`);
   }
   await db.exec(`CREATE FUNCTION posting_guard() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Do not repost recovered history';END $$;CREATE TRIGGER guard BEFORE INSERT ON transactions FOR EACH ROW EXECUTE FUNCTION posting_guard();`);
   const tables=Object.fromEntries(BACKUP_TABLES.map(({name})=>[name,[]])) as BackupTables;
   tables.organizations=[{id:'shop'}];tables.payment_accounts=[{id:'cash',organization_id:'shop',balance_paisa:40000}];
   tables.transactions=[{id:'sale',organization_id:'shop',account_id:'cash',amount_paisa:40000}];tables.inventory_documents=[{id:'document',organization_id:'shop',document_number:25}];
   const archive=createBackupArchive(tables,'https://source.supabase.test');const sql=buildRestoreSql(archive);
   await db.exec(sql);
   expect((await db.query('SELECT balance_paisa FROM payment_accounts')).rows).toEqual([{balance_paisa:40000}]);
   expect((await db.query("INSERT INTO inventory_documents(id) VALUES('next') RETURNING document_number")).rows).toEqual([{document_number:26}]);
   await expect(db.exec(sql)).rejects.toThrow('empty target');await db.exec('ROLLBACK');
   expect((await db.query('SELECT count(*)::integer AS n FROM transactions')).rows).toEqual([{n:1}]);
  }finally{await db.close();}
 },30000);
 it('checks foreign keys inside the restore transaction and rolls back invalid records',async()=>{
  const db=new PGlite();
  try{
   for(const spec of BACKUP_TABLES)await db.exec(`CREATE TABLE public."${spec.name}"(${spec.primaryKey} text${'scopeKey'in spec?`,${spec.scopeKey} text`:''}${spec.name==='ticket_bookings'?',document_id text':''})`);
   await db.exec('ALTER TABLE inventory_documents ADD PRIMARY KEY(id);ALTER TABLE ticket_bookings ADD FOREIGN KEY(document_id) REFERENCES inventory_documents(id);');
   const tables=Object.fromEntries(BACKUP_TABLES.map(({name})=>[name,[]])) as BackupTables;tables.ticket_bookings=[{id:'ticket',document_id:'missing'}];
   await expect(db.exec(buildRestoreSql(createBackupArchive(tables,'https://source.test')))).rejects.toThrow('foreign key failed');await db.exec('ROLLBACK');
   expect((await db.query('SELECT * FROM ticket_bookings')).rows).toEqual([]);
  }finally{await db.close();}
 },30000);
});
